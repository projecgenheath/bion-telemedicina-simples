import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { criarSessaoLegada, hashSenha, registrarAudit } from "@/lib/server/auth";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { carregarDados } from "@/lib/server/dados";
import { corpoObjeto, falha, lerCorpoJson } from "@/lib/server/http";
import {
  LIMITE_REGISTRO_IP_POR_HORA,
  limitarAsync,
  obterIp,
  resposta429,
} from "@/lib/server/rate-limit";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { erroFilaEmail } from "@/lib/cadastro/fila-email";
import { urlRetornoAuth } from "@/lib/cadastro/retorno-auth";
import { desfazerAuth, ERRO_CADASTRO_GENERICO } from "@/lib/server/cadastro";
import { exigirChaveCofre, hashCpf } from "@/lib/server/cofre";
import { protegerCpfCaptador } from "@/lib/server/captador-acesso";
import {
  PAPEL_CAPTADOR,
  STATUS_PERFIL_CAPTADOR_PADRAO,
} from "@/lib/captadores-modelo";
import { validarCadastroCaptador } from "@/lib/captadores-validacao";

const HEADERS_NO_STORE = { "Cache-Control": "no-store" } as const;

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: HEADERS_NO_STORE });
}

/**
 * POST /api/captador/cadastro — cadastro PÚBLICO do captador (PR 3).
 *
 * Cria conta (Supabase Auth + User CAPTADOR) e PerfilCaptador nascendo com
 * status = "pendente". CPF nunca é salvo em texto puro: grava cpfCifrado
 * (AES-256-GCM via BION_COFRE_CHAVE) e cpfHash (HMAC-SHA256 dos 11 dígitos).
 */
export async function POST(req: NextRequest) {
  try {
    const bruto = corpoObjeto(await lerCorpoJson(req));
    if (!bruto) return jsonNoStore({ erro: "Corpo da requisição inválido." }, 400);

    const teto = await limitarAsync(
      `cadastro-captador:ip:${obterIp(req)}`,
      LIMITE_REGISTRO_IP_POR_HORA,
      3_600_000,
    );
    if (!teto.permitido) return resposta429(teto.restanteSeg);

    const validado = validarCadastroCaptador(bruto);
    if (!validado.ok) {
      return jsonNoStore({ erro: validado.erro, campo: validado.campo }, 400);
    }

    // Fail-fast antes de criar qualquer usuário no Supabase Auth.
    exigirChaveCofre();

    const dados = validado.valor;
    const cpfHash = hashCpf(dados.cpfDigitos);
    if (!cpfHash) {
      return jsonNoStore({ erro: "CPF inválido.", campo: "cpf" }, 400);
    }

    const [emailExiste, cpfExiste, slugExiste] = await Promise.all([
      db.user.findUnique({ where: { email: dados.email }, select: { id: true } }),
      db.perfilCaptador.findUnique({ where: { cpfHash }, select: { id: true } }),
      db.perfilCaptador.findUnique({ where: { slug: dados.slug }, select: { id: true } }),
    ]);

    if (emailExiste || cpfExiste) {
      return jsonNoStore({ erro: ERRO_CADASTRO_GENERICO }, 409);
    }
    if (slugExiste) {
      return jsonNoStore(
        { erro: "Este identificador (slug) já está em uso. Escolha outro.", campo: "slug" },
        409,
      );
    }

    const senhaHash = await hashSenha(dados.senha);
    let supabaseId: string | null = null;
    let temSessao = false;

    if (supabaseConfigurado()) {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.signUp({
        email: dados.email,
        password: dados.senha,
        options: {
          data: { nome: dados.nome },
          emailRedirectTo: urlRetornoAuth(req.nextUrl.origin, process.env.NEXT_PUBLIC_APP_URL),
        },
      });
      if (error || !data.user) {
        if (erroFilaEmail(error)) {
          console.warn(
            "[cadastro-captador] fila de e-mail cheia; fallback sem confirmação por e-mail:",
            error?.message,
          );
          const semEmail = await createSupabaseAdminClient().auth.admin.createUser({
            email: dados.email,
            password: dados.senha,
            email_confirm: true,
            user_metadata: { nome: dados.nome },
          });
          if (semEmail.error || !semEmail.data.user) {
            if (semEmail.error) console.error("[cadastro-captador] fallback recusou:", semEmail.error.message);
            return jsonNoStore({ erro: ERRO_CADASTRO_GENERICO }, 400);
          }
          supabaseId = semEmail.data.user.id;
          const login = await supabase.auth.signInWithPassword({
            email: dados.email,
            password: dados.senha,
          });
          temSessao = !!login.data.session;
        } else {
          if (error) console.error("[cadastro-captador] Supabase Auth recusou:", error.message);
          return jsonNoStore({ erro: ERRO_CADASTRO_GENERICO }, 400);
        }
      } else {
        supabaseId = data.user.id;
        temSessao = !!data.session;
      }
    }

    let criado: {
      user: {
        id: string;
        nome: string;
        email: string;
        supabaseId: string | null;
        precisaTrocarSenha: boolean;
      };
      perfil: {
        id: string;
        status: string;
        slug: string;
        nomeExibicao: string;
      };
    };

    try {
      criado = await db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            supabaseId,
            nome: dados.nome,
            email: dados.email,
            senhaHash,
            role: PAPEL_CAPTADOR,
            status: "ativo",
          },
          select: {
            id: true,
            nome: true,
            email: true,
            supabaseId: true,
            precisaTrocarSenha: true,
          },
        });

        const cpfProtegido = protegerCpfCaptador(user.id, {
          nome: dados.nome,
          cpfDigitos: dados.cpfDigitos,
        });

        const perfil = await tx.perfilCaptador.create({
          data: {
            usuarioId: user.id,
            status: STATUS_PERFIL_CAPTADOR_PADRAO,
            slug: dados.slug,
            nomeExibicao: dados.nome,
            telefoneContato: dados.telefoneContato,
            cpfCifrado: cpfProtegido.cpfCifrado,
            cpfHash: cpfProtegido.cpfHash,
            tipoChavePix: dados.tipoChavePix,
            chavePix: dados.chavePix,
          },
          select: {
            id: true,
            status: true,
            slug: true,
            nomeExibicao: true,
          },
        });

        await tx.notificacao.create({
          data: {
            paraRole: "ADMIN",
            tipo: "suporte",
            titulo: "Novo captador aguardando aprovação",
            texto: `Identificador @${perfil.slug}. Confira em Operação → Captadores.`,
          },
        });

        return { user, perfil };
      });
    } catch (err) {
      if (supabaseId) await desfazerAuth(supabaseId);
      const code = (err as { code?: string })?.code;
      if (code === "P2002") {
        return jsonNoStore({ erro: ERRO_CADASTRO_GENERICO }, 409);
      }
      console.error("[cadastro-captador] falha na transação:", err);
      return jsonNoStore({ erro: "Não foi possível concluir o cadastro. Tente novamente." }, 500);
    }

    const usuario = {
      id: criado.user.id,
      nome: criado.user.nome,
      email: criado.user.email,
      role: PAPEL_CAPTADOR,
      precisaTrocarSenha: criado.user.precisaTrocarSenha,
      supabaseId: criado.user.supabaseId,
    };

    await registrarAudit(usuarioSemNome(usuario), {
      acao: "CADASTRO_CAPTADOR_REALIZADO",
      categoria: "autenticacao",
      entidade: "perfil_captador",
      entidadeId: criado.perfil.id,
      detalhes: `Novo captador cadastrado (@${criado.perfil.slug}, status pendente)`,
    });

    if (supabaseId && !temSessao) {
      return jsonNoStore(
        {
          ok: true,
          status: criado.perfil.status,
          precisaConfirmarEmail: true,
          mensagem: "Cadastro enviado! Confirme seu e-mail e aguarde a aprovação da equipe BION.",
        },
        201,
      );
    }

    if (!supabaseId) await criarSessaoLegada(usuario.id);

    return jsonNoStore(
      {
        ok: true,
        status: criado.perfil.status,
        autenticado: true,
        perfil: criado.perfil,
        dados: await carregarDados(usuario),
      },
      201,
    );
  } catch (erro) {
    return falha(erro);
  }
}
