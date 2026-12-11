import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { criarSessaoLegada, hashSenha, registrarAudit } from "@/lib/server/auth";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { carregarDados } from "@/lib/server/dados";
import { ok, falha, lerCorpoJson, corpoObjeto, textoDoCorpo } from "@/lib/server/http";
import {
  limitarAsync,
  obterIp,
  resposta429,
  validarSenhaForte,
  LIMITE_REGISTRO_IP_POR_HORA,
} from "@/lib/server/rate-limit";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { erroFilaEmail } from "@/lib/cadastro/fila-email";
import { validarDadosMedico, validarEmail, validarNome } from "@/lib/cadastro/regras";
import { urlRetornoAuth } from "@/lib/cadastro/retorno-auth";
import {
  crmEmUso,
  criarContaMedico,
  desfazerAuth,
  ERRO_CADASTRO_GENERICO,
} from "@/lib/server/cadastro";
import { validarAceiteTermos } from "@/lib/aceite-termos";
import { auditarAceiteCadastro, type LinhasAceite } from "@/lib/server/aceite-termos";

/**
 * POST /api/auth/registro-medico — cadastro PÚBLICO do médico (dez/2026).
 *
 * Cria a conta (Supabase Auth + User MEDICO) com PerfilMedico.status
 * "pendente": o médico entra no app, mas não aparece para pacientes nem
 * atende até a administração conferir o CRM e aprovar (Médicos → Validação).
 * Aceite obrigatório do Contrato de Intermediação (Termos do Médico) e da
 * Política de Privacidade, nas versões vigentes. Mesmas proteções do
 * cadastro do paciente: rate-limit por IP, senha forte e erro genérico
 * para e-mail ou CRM repetido (B3, sem enumeração). O documento gravado
 * é o CPF ou o CNPJ (PerfilMedico.cpf / .cnpj), o que o médico informar.
 */
export async function POST(req: NextRequest) {
  try {
    const bruto = corpoObjeto(await lerCorpoJson(req));
    if (!bruto) return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400 });

    const teto = await limitarAsync(`registro-medico:ip:${obterIp(req)}`, LIMITE_REGISTRO_IP_POR_HORA, 3_600_000);
    if (!teto.permitido) return resposta429(teto.restanteSeg);

    const rn = validarNome(bruto.nome);
    if (!rn.ok) return NextResponse.json({ erro: rn.erro, campo: "nome" }, { status: 400 });
    const re = validarEmail(bruto.email);
    if (!re.ok) return NextResponse.json({ erro: re.erro, campo: "email" }, { status: 400 });
    const senha = textoDoCorpo(bruto.senha) ?? "";
    const erroSenha = validarSenhaForte(senha);
    if (erroSenha) return NextResponse.json({ erro: erroSenha, campo: "senha" }, { status: 400 });
    const dadosOk = validarDadosMedico(bruto);
    if (!dadosOk.ok) return NextResponse.json({ erro: dadosOk.erro, campo: dadosOk.campo }, { status: 400 });
    const aceite = validarAceiteTermos("MEDICO", bruto.aceiteTermos);
    if (!aceite.ok) return NextResponse.json({ erro: aceite.erro, campo: "aceiteTermos" }, { status: 400 });

    const nome = rn.valor;
    const email = re.valor;
    const dados = dadosOk.valor;

    if (
      (await db.user.findUnique({ where: { email }, select: { id: true } })) ||
      (await crmEmUso(dados.crm))
    ) {
      return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 409 });
    }

    const senhaHash = await hashSenha(senha);
    let supabaseId: string | null = null;
    let temSessao = false;
    if (supabaseConfigurado()) {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.signUp({
        email,
        password: senha,
        // Mesma regra do paciente: o celular não abre localhost.
        options: {
          data: { nome },
          emailRedirectTo: urlRetornoAuth(req.nextUrl.origin, process.env.NEXT_PUBLIC_APP_URL),
        },
      });
      if (error || !data.user) {
        // Incidente (dez/2026): com a fila de e-mail cheia o signUp era
        // recusado e a pessoa ficava sem conta. Fallback: cria no Auth já
        // confirmada (service role) e abre sessão com a senha informada.
        // O médico segue pendente da conferência de CRM; com SMTP normal o
        // fluxo de confirmação por e-mail continua valendo.
        if (erroFilaEmail(error)) {
          console.warn("[registro-medico] fila de e-mail cheia; fallback sem confirmação por e-mail:", error?.message);
          const semEmail = await createSupabaseAdminClient().auth.admin.createUser({
            email,
            password: senha,
            email_confirm: true,
            user_metadata: { nome },
          });
          if (semEmail.error || !semEmail.data.user) {
            if (semEmail.error) console.error("[registro-medico] fallback recusou:", semEmail.error.message);
            return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 400 });
          }
          supabaseId = semEmail.data.user.id;
          const login = await supabase.auth.signInWithPassword({ email, password: senha });
          temSessao = !!login.data.session;
          if (!temSessao) {
            return NextResponse.json({ ok: true, role: "MEDICO", mensagem: "Conta criada. Entre com sua senha." }, { status: 201 });
          }
        } else {
          if (error) console.error("[registro-medico] Supabase Auth recusou o cadastro:", error.message);
          return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 400 });
        }
      }
      if (data.user) {
        supabaseId = data.user.id;
        temSessao = !!data.session;
      }
    }

    let criado: Awaited<ReturnType<typeof criarContaMedico>>;
    try {
      criado = await db.$transaction((tx) => criarContaMedico(tx, { supabaseId, nome, email, senhaHash }, dados, aceite.valor));
    } catch {
      if (supabaseId) await desfazerAuth(supabaseId);
      return NextResponse.json({ erro: "Não foi possível concluir o cadastro. Tente novamente." }, { status: 500 });
    }

    const usuario = {
      id: criado.row.id,
      nome: criado.row.nome,
      email: criado.row.email,
      role: "MEDICO" as const,
      precisaTrocarSenha: criado.row.precisaTrocarSenha,
      supabaseId: criado.row.supabaseId,
    };
    await auditarAceiteCadastro(usuario, "MEDICO", aceite.valor, criado.linhas as LinhasAceite);
    await registrarAudit(usuarioSemNome(usuario), {
      acao: "CADASTRO_REALIZADO",
      categoria: "autenticacao",
      entidade: "usuario",
      entidadeId: usuario.id,
      detalhes: "Novo médico pelo cadastro público (pendente de aprovação)",
    });

    if (supabaseId && !temSessao) {
      return NextResponse.json(
        { erro: "Conta criada. Confirme o e-mail e faça login.", precisaConfirmarEmail: true },
        { status: 201 },
      );
    }
    if (!supabaseId) await criarSessaoLegada(usuario.id);
    return ok(await carregarDados(usuario));
  } catch (erro) {
    return falha(erro);
  }
}
