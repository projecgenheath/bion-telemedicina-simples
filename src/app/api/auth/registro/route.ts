import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  criarSessaoLegada,
  hashSenha,
  registrarAudit,
} from "@/lib/server/auth";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { carregarDados } from "@/lib/server/dados";
import {ok, falha, lerCorpoJson, corpoObjeto, textoDoCorpo} from "@/lib/server/http";
import {
  limitarAsync,
  obterIp,
  resposta429,
  validarSenhaForte,
  LIMITE_REGISTRO_IP_POR_HORA,
} from "@/lib/server/rate-limit";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { validarDadosPaciente, validarNome } from "@/lib/cadastro/regras";
import { urlRetornoAuth } from "@/lib/cadastro/retorno-auth";
import { erroFilaEmail } from "@/lib/cadastro/fila-email";
import { criarContaPaciente, desfazerAuth, ERRO_CADASTRO_GENERICO } from "@/lib/server/cadastro";
import { cpfEmUsoPorOutroPaciente } from "@/lib/server/cpf-paciente";
import { validarAceiteTermos } from "@/lib/aceite-termos";
import { auditarAceiteCadastro, type LinhasAceite } from "@/lib/server/aceite-termos";
import { lerOrigemDoCorpo, registrarOrigemAquisicao } from "@/lib/server/aquisicao";
import { enviarCadastroMeta } from "@/lib/server/meta-conversoes";

/**
 * Guarda a origem (só com consentimento) e avisa a Meta pelo servidor.
 * Qualquer falha aqui é registro de anúncio: nunca derruba o cadastro.
 */
async function registrarRastreamentoDoCadastro(
  usuario: { id: string; nome: string; email: string },
  telefone: string | null,
  origem: ReturnType<typeof lerOrigemDoCorpo>,
  consentimento: { aceito: boolean; versao: string | null | undefined; eventoId: string | null | undefined },
  req: NextRequest,
): Promise<void> {
  if (!consentimento.aceito || !origem) return;
  try {
    await registrarOrigemAquisicao({
      usuarioId: usuario.id,
      origem,
      consentimentoVersao: consentimento.versao,
    });
  } catch (erro) {
    console.warn("[aquisicao] origem não gravada:", erro instanceof Error ? erro.message : erro);
  }
  await enviarCadastroMeta({
    usuarioId: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    telefone,
    eventId: consentimento.eventoId || null,
    ip: obterIp(req),
    userAgent: req.headers.get("user-agent"),
    fbclid: origem.primeiro.fbclid,
    fbclidEm: origem.primeiro.em,
    origemUrl: origem.primeiro.landing,
  });
}

export async function POST(req: NextRequest) {
  try {
    // B1 (mesma família): guarda de objeto/tipo antes de .trim().
    const bruto = corpoObjeto(await lerCorpoJson(req));
    if (!bruto) {
      return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }
    const body = {
      nome: textoDoCorpo(bruto.nome),
      email: textoDoCorpo(bruto.email),
      senha: textoDoCorpo(bruto.senha),
      aceiteTermos: bruto.aceiteTermos,
      // Medição de anúncios (LGPD): só existe quando o paciente aceitou no
      // banner. Inválido = ignorado, nunca recusa o cadastro.
      origem: bruto.origem,
      consentimentoMarketing: bruto.consentimentoMarketing === true,
      consentimentoVersao: textoDoCorpo(bruto.consentimentoVersao),
      metaEventId: textoDoCorpo(bruto.metaEventId),
    };
    const origem = lerOrigemDoCorpo(body.origem);

    const teto = await limitarAsync(
      `registro:ip:${obterIp(req)}`,
      LIMITE_REGISTRO_IP_POR_HORA,
      3_600_000,
    );
    if (!teto.permitido) return resposta429(teto.restanteSeg);

    const rn = validarNome(body.nome);
    if (!rn.ok) return NextResponse.json({ erro: rn.erro, campo: "nome" }, { status: 400 });
    const nome = rn.valor;
    const email = body.email?.trim().toLowerCase();
    const senha = body.senha ?? "";

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ erro: "Informe um e-mail válido.", campo: "email" }, { status: 400 });
    }
    const erroSenha = validarSenhaForte(senha);
    if (erroSenha) return NextResponse.json({ erro: erroSenha, campo: "senha" }, { status: 400 });

    // Cadastro completo (dez/2026): CPF, nascimento (18+), sexo, telefone e
    // endereço são obrigatórios; convênio e alergias, opcionais.
    const dadosOk = validarDadosPaciente(bruto);
    if (!dadosOk.ok) return NextResponse.json({ erro: dadosOk.erro, campo: dadosOk.campo }, { status: 400 });
    const dados = dadosOk.valor;

    // Aceite obrigatório dos Termos de Uso do Paciente e da Política de
    // Privacidade (versões vigentes). Validado ANTES de criar qualquer conta.
    const aceite = validarAceiteTermos("PACIENTE", body.aceiteTermos);
    if (!aceite.ok) {
      return NextResponse.json({ erro: aceite.erro, campo: "aceiteTermos" }, { status: 400 });
    }

    const existente = await db.user.findUnique({ where: { email } });
    if (existente) {
      // B3: genérico (não confirma que o e-mail tem conta).
      return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 409 });
    }

    // M4: o CPF não pode pertencer a outro paciente. Validado ANTES de criar
    // a conta no Supabase Auth.
    if (await cpfEmUsoPorOutroPaciente(dados.cpf)) {
      // B3: genérico, sem campo — não confirma que o CPF tem conta.
      return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 409 });
    }

    // --- Supabase Auth (usuário aparece em Authentication → Users) ---
    if (supabaseConfigurado()) {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.signUp({
        email,
        password: senha,
        // O link abre no celular. Localhost e hostname vazio não servem:
        // a URL https pública também precisa estar nas Redirect URLs do
        // Supabase; sem isso o Supabase usa a Site URL.
        options: {
          data: { nome },
          emailRedirectTo: urlRetornoAuth(req.nextUrl.origin, process.env.NEXT_PUBLIC_APP_URL),
        },
      });
      let supabaseId: string | null = null;
      let sessaoViva = !!data.session;
      if (error || !data.user) {
        // Incidente (dez/2026): com a fila de e-mail cheia o signUp era
        // recusado e a pessoa ficava sem conta. Fallback: cria no Auth já
        // confirmada (service role) e abre sessão com a senha informada.
        // Com SMTP normal o fluxo de confirmação por e-mail continua valendo.
        if (erroFilaEmail(error)) {
          console.warn("[registro] fila de e-mail cheia; fallback sem confirmação por e-mail:", error?.message);
          const semEmail = await createSupabaseAdminClient().auth.admin.createUser({
            email,
            password: senha,
            email_confirm: true,
            user_metadata: { nome },
          });
          if (semEmail.error || !semEmail.data.user) {
            if (semEmail.error) console.error("[registro] fallback recusou:", semEmail.error.message);
            return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 400 });
          }
          supabaseId = semEmail.data.user.id;
          const login = await supabase.auth.signInWithPassword({ email, password: senha });
          sessaoViva = !!login.data.session;
          if (!sessaoViva) {
            return NextResponse.json({ ok: true, role: "PACIENTE", mensagem: "Conta criada. Entre com sua senha." }, { status: 201 });
          }
        } else {
          // B3: nunca repassar o error.message cru do Supabase (ele distingue
          // "usuário já registrado" de outros erros — enumeração + vazamento
          // de detalhe do provedor). Detalhe fica só no log do servidor.
          if (error) console.error("[registro] Supabase Auth recusou o cadastro:", error.message);
          return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 400 });
        }
      } else {
        supabaseId = data.user.id;
      }

      // Usuário + perfil + aceite numa transação só (tudo ou nada). Se falhar,
      // desfaz também a conta no Supabase Auth para não sobrar conta sem aceite.
      const senhaHash = await hashSenha(senha);
      let criado: { row: { id: string; nome: string; email: string; precisaTrocarSenha: boolean; supabaseId: string | null }; linhas: LinhasAceite };
      try {
        criado = await db.$transaction((tx) =>
          criarContaPaciente(tx, { supabaseId, nome, email, senhaHash }, dados, aceite.valor),
        );
      } catch {
        await desfazerAuth(supabaseId);
        return NextResponse.json(
          { erro: "Não foi possível concluir o cadastro. Tente novamente." },
          { status: 500 },
        );
      }

      const usuario = {
        id: criado.row.id,
        nome: criado.row.nome,
        email: criado.row.email,
        role: "PACIENTE" as const,
        precisaTrocarSenha: criado.row.precisaTrocarSenha,
        supabaseId: criado.row.supabaseId,
      };
      // Auditoria antes do retorno de "confirme o e-mail" (aceite já gravado).
      await auditarAceiteCadastro(usuario, "PACIENTE", aceite.valor, criado.linhas);
      await registrarAudit(usuarioSemNome(usuario), {
        acao: "CADASTRO_REALIZADO",
        categoria: "autenticacao",
        entidade: "usuario",
        entidadeId: usuario.id,
        detalhes: "Novo paciente via Supabase Auth",
      });
      await registrarRastreamentoDoCadastro(
        usuario,
        dados.telefone ?? null,
        origem,
        {
          aceito: body.consentimentoMarketing,
          versao: body.consentimentoVersao ?? null,
          eventoId: body.metaEventId ?? null,
        },
        req,
      );

      // Se o projeto exige confirmação de e-mail, pode não haver sessão ainda
      if (!sessaoViva) {
        return NextResponse.json(
          {
            erro:
              "Conta criada. Confirme o e-mail (se exigido no Supabase) e faça login.",
            precisaConfirmarEmail: true,
          },
          { status: 201 },
        );
      }
      return ok(await carregarDados(usuario));
    }

    // --- Fallback sem Supabase ---
    const senhaHash = await hashSenha(senha);
    const { row: user, linhas } = await db.$transaction((tx) =>
      criarContaPaciente(tx, { supabaseId: null, nome, email, senhaHash }, dados, aceite.valor),
    );
    await criarSessaoLegada(user.id);
    const usuario = {
      id: user.id,
      nome: user.nome,
      email: user.email,
      role: "PACIENTE" as const,
      precisaTrocarSenha: user.precisaTrocarSenha,
    };
    await auditarAceiteCadastro(usuario, "PACIENTE", aceite.valor, linhas);
    await registrarAudit(usuarioSemNome(usuario), {
      acao: "CADASTRO_REALIZADO",
      categoria: "autenticacao",
      entidade: "usuario",
      entidadeId: usuario.id,
      detalhes: "Novo paciente (legado)",
    });
    await registrarRastreamentoDoCadastro(
      usuario,
      dados.telefone ?? null,
      origem,
      {
        aceito: body.consentimentoMarketing,
        versao: body.consentimentoVersao ?? null,
        eventoId: body.metaEventId ?? null,
      },
      req,
    );
    return ok(await carregarDados(usuario));
  } catch (erro) {
    return falha(erro);
  }
}
