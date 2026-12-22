import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit, COOKIE_RECUPERACAO } from "@/lib/server/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { destinoDepoisDeEntrar } from "@/lib/agendar-publico";

/**
 * GET /auth/callback — volta do Supabase Auth (dez/2026).
 *
 * Usado por: "Continuar com Google" (signInWithOAuth, PKCE) e pelo link do
 * e-mail de confirmação do cadastro. Troca o `code` pela sessão (cookies do
 * Supabase) e decide para onde ir:
 *  - conta BION já vinculada (User.supabaseId) e ativa → home do perfil;
 *  - Google sem conta BION ainda → /entrar/completar (CPF, telefone,
 *    endereço / CRM… e aceite dos termos; só então a conta é criada);
 *  - e-mail que já tem conta BION NÃO vinculada a este login → recusa (A5:
 *    sem prova da senha não há vínculo) e pede para entrar com e-mail e senha.
 *
 * No app Android a volta chega por br.com.bion.app://auth/callback?code=…;
 * o MainActivity abre esta mesma rota DENTRO do WebView (onde está o
 * code_verifier do PKCE).
 */
function para(req: NextRequest, caminho: string) {
  return NextResponse.redirect(new URL(caminho, req.nextUrl.origin));
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const p = q.get("perfil");
  const perfil = p === "medico" || p === "paciente" ? p : "escolher";
  const voltar = q.get("voltar");
  const code = q.get("code");
  // tipo=recovery: volta do link de redefinição de senha do e-mail.
  const tipo = q.get("tipo");
  const erroLink =
    tipo === "recovery"
      ? "redefinir-expirado"
      : tipo === "confirmacao"
        ? "confirmar-entrar-com-senha"
        : q.get("error") === "access_denied"
          ? "google-cancelado"
          : "google";
  if (!supabaseConfigurado() || !code) {
    return para(req, `/entrar?erro=${erroLink}`);
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    console.warn("[auth/callback] troca do código falhou:", error?.message);
    return para(req, `/entrar?erro=${erroLink}`);
  }
  const authUser = data.user;

  const row = await db.user.findUnique({
    where: { supabaseId: authUser.id },
    select: { id: true, nome: true, email: true, role: true, status: true, precisaTrocarSenha: true },
  });
  if (row) {
    if (row.status !== "ativo") {
      await supabase.auth.signOut().catch(() => {});
      return para(req, `/entrar?erro=${row.status === "suspenso" ? "suspensa" : "inativa"}`);
    }
    const provedor = (authUser.app_metadata?.provider as string | undefined) ?? "email";
    await registrarAudit(
      {
        id: row.id,
        nome: row.nome,
        email: row.email,
        role: row.role as "PACIENTE" | "MEDICO" | "ADMIN" | "CLINICA" | "CAPTADOR",
        precisaTrocarSenha: row.precisaTrocarSenha,
      },
      {
        acao: "LOGIN",
        categoria: "autenticacao",
        detalhes:
          provedor === "google"
            ? "Login com Google (Supabase Auth)"
            : tipo === "recovery"
              ? "Login pelo link de redefinição de senha"
              : "Login pelo link de confirmação do e-mail",
      },
    ).catch(() => {});
    if (tipo === "recovery") {
      // Cookie curto: só ele libera definir senha sem a atual na rota de
      // confirmar. Expirar em 15 min fecha a janela do link usado.
      const resp = para(req, "/redefinir-senha");
      resp.cookies.set(COOKIE_RECUPERACAO, "1", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 900,
        secure: process.env.NODE_ENV === "production",
      });
      return resp;
    }
    return para(req, destinoDepoisDeEntrar(row.role.toLowerCase(), voltar));
  }

  const email = (authUser.email ?? "").trim().toLowerCase();
  if (email && (await db.user.findUnique({ where: { email }, select: { id: true } }))) {
    // Conta BION com o mesmo e-mail, mas sem vínculo com este login (ex.:
    // conta antiga só no banco). Não vincula sem a senha (A5).
    await registrarAudit(null, {
      acao: "VINCULO_AUTH_RECUSADO",
      categoria: "autenticacao",
      severidade: "warning",
      entidade: "supabase_auth",
      entidadeId: authUser.id,
      detalhes: "Login social com e-mail de conta existente não vinculada (pedido para entrar com senha)",
    }).catch(() => {});
    await supabase.auth.signOut().catch(() => {});
    return para(req, "/entrar?erro=vinculo");
  }

  // Link de recuperação de um login Auth sem conta BION: não há senha BION
  // para redefinir; manda entrar com e-mail e senha.
  if (tipo === "recovery") {
    await supabase.auth.signOut().catch(() => {});
    return para(req, "/entrar?erro=redefinir-sem-conta");
  }

  const params = new URLSearchParams({ perfil });
  if (voltar) params.set("voltar", voltar);
  return para(req, `/entrar/completar?${params.toString()}`);
}
