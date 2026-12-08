import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { carregarDados } from "@/lib/server/dados";
import { ok, falha, lerCorpoJson, corpoObjeto } from "@/lib/server/http";
import { limitarAsync, obterIp, resposta429, LIMITE_REGISTRO_IP_POR_HORA } from "@/lib/server/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { validarDadosMedico, validarDadosPaciente, validarNome } from "@/lib/cadastro/regras";
import {
  cpfEmUsoPorOutroMedico,
  crmEmUso,
  criarContaMedico,
  criarContaPaciente,
  ERRO_CADASTRO_GENERICO,
} from "@/lib/server/cadastro";
import { cpfEmUsoPorOutroPaciente } from "@/lib/server/cpf-paciente";
import { validarAceiteTermos } from "@/lib/aceite-termos";
import { auditarAceiteCadastro } from "@/lib/server/aceite-termos";

/**
 * Fim do cadastro de quem entrou com Google (dez/2026).
 *
 * O /auth/callback já abriu a sessão no Supabase Auth, mas a conta BION
 * (User + perfil + aceite) só nasce aqui, depois que a pessoa informa o que
 * o Google não dá (CPF, nascimento, telefone, endereço / CRM…) e aceita os
 * termos. O e-mail vem SEMPRE do login (verificado pelo Google), nunca do
 * corpo da requisição.
 */
async function usuarioDoLogin() {
  if (!supabaseConfigurado()) return null;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  const u = data.user;
  if (!u?.id || !u.email || !u.email_confirmed_at) return null;
  return u;
}

function nomeDoGoogle(meta: Record<string, unknown> | undefined): string {
  const n = meta?.full_name ?? meta?.name ?? meta?.nome;
  return typeof n === "string" ? n.trim().slice(0, 120) : "";
}

/** GET: dados do login (nome e e-mail) para a tela de completar o cadastro. */
export async function GET() {
  try {
    const u = await usuarioDoLogin();
    if (!u) return NextResponse.json({ erro: "Entre com o Google para continuar." }, { status: 401 });
    const ja = await db.user.findUnique({ where: { supabaseId: u.id }, select: { id: true } });
    return NextResponse.json({
      jaCadastrado: !!ja,
      email: u.email,
      nome: nomeDoGoogle(u.user_metadata),
      provedor: (u.app_metadata?.provider as string | undefined) ?? "email",
    });
  } catch (erro) {
    return falha(erro);
  }
}

export async function POST(req: NextRequest) {
  try {
    const u = await usuarioDoLogin();
    if (!u) return NextResponse.json({ erro: "Sua sessão do Google expirou. Entre de novo." }, { status: 401 });

    const teto = await limitarAsync(`completar-cadastro:ip:${obterIp(req)}`, LIMITE_REGISTRO_IP_POR_HORA, 3_600_000);
    if (!teto.permitido) return resposta429(teto.restanteSeg);

    const bruto = corpoObjeto(await lerCorpoJson(req));
    if (!bruto) return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    const perfil: "MEDICO" | "PACIENTE" = bruto.perfil === "MEDICO" ? "MEDICO" : "PACIENTE";

    const rn = validarNome(bruto.nome);
    if (!rn.ok) return NextResponse.json({ erro: rn.erro, campo: "nome" }, { status: 400 });
    const aceite = validarAceiteTermos(perfil, bruto.aceiteTermos);
    if (!aceite.ok) return NextResponse.json({ erro: aceite.erro, campo: "aceiteTermos" }, { status: 400 });

    const email = u.email!.trim().toLowerCase();
    const conta = { supabaseId: u.id, nome: rn.valor, email, senhaHash: `supabase:${u.id}` };
    if (
      (await db.user.findUnique({ where: { supabaseId: u.id }, select: { id: true } })) ||
      (await db.user.findUnique({ where: { email }, select: { id: true } }))
    ) {
      return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 409 });
    }

    let criado: Awaited<ReturnType<typeof criarContaPaciente>>;
    if (perfil === "PACIENTE") {
      const d = validarDadosPaciente(bruto);
      if (!d.ok) return NextResponse.json({ erro: d.erro, campo: d.campo }, { status: 400 });
      if (await cpfEmUsoPorOutroPaciente(d.valor.cpf)) {
        return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 409 });
      }
      criado = await db.$transaction((tx) => criarContaPaciente(tx, conta, d.valor, aceite.valor));
    } else {
      const d = validarDadosMedico(bruto);
      if (!d.ok) return NextResponse.json({ erro: d.erro, campo: d.campo }, { status: 400 });
      if ((await cpfEmUsoPorOutroMedico(d.valor.cpf)) || (await crmEmUso(d.valor.crm))) {
        return NextResponse.json({ erro: ERRO_CADASTRO_GENERICO }, { status: 409 });
      }
      criado = await db.$transaction((tx) => criarContaMedico(tx, conta, d.valor, aceite.valor));
    }

    const usuario = {
      id: criado.row.id,
      nome: criado.row.nome,
      email: criado.row.email,
      role: perfil,
      precisaTrocarSenha: false,
      supabaseId: u.id,
    };
    await auditarAceiteCadastro(usuario, perfil, aceite.valor, criado.linhas);
    await registrarAudit(usuarioSemNome(usuario), {
      acao: "CADASTRO_REALIZADO",
      categoria: "autenticacao",
      entidade: "usuario",
      entidadeId: usuario.id,
      detalhes:
        perfil === "MEDICO"
          ? "Novo médico com Google (pendente de aprovação)"
          : "Novo paciente com Google",
    });
    return ok(await carregarDados(usuario));
  } catch (erro) {
    return falha(erro);
  }
}
