import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit, COOKIE_RECUPERACAO } from "@/lib/server/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { tokenHashValido } from "@/lib/cadastro/link-redefinicao";

/**
 * POST /api/auth/redefinir-senha/abrir — a pessoa tocou em "Continuar" na
 * tela /redefinir-senha/link.
 *
 * Confere o token_hash com verifyOtp (type recovery) no servidor: não usa
 * cookie PKCE, então funciona em qualquer navegador/app e nos três endereços
 * do app. Deu certo e a conta BION está ativa: grava o cookie curto de
 * recuperação (o mesmo do /auth/callback?tipo=recovery) e leva a
 * /redefinir-senha. Falhou: /entrar?erro=redefinir-expirado.
 */
function para(req: NextRequest, caminho: string) {
  // 303: o navegador troca o POST por GET na página de destino.
  return NextResponse.redirect(new URL(caminho, req.nextUrl.origin), 303);
}

export async function POST(req: NextRequest) {
  let tokenHash = "";
  try {
    const form = await req.formData();
    const v = form.get("token_hash");
    tokenHash = typeof v === "string" ? v : "";
  } catch {
    tokenHash = "";
  }
  if (!supabaseConfigurado() || !tokenHashValido(tokenHash)) {
    return para(req, "/entrar?erro=redefinir-expirado");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
  if (error || !data.user) {
    console.warn("[redefinir-senha/abrir] token_hash recusado:", error?.message);
    return para(req, "/entrar?erro=redefinir-expirado");
  }

  const row = await db.user.findUnique({
    where: { supabaseId: data.user.id },
    select: { id: true, nome: true, email: true, role: true, status: true, precisaTrocarSenha: true },
  });
  if (!row) {
    await supabase.auth.signOut().catch(() => {});
    return para(req, "/entrar?erro=redefinir-sem-conta");
  }
  if (row.status !== "ativo") {
    await supabase.auth.signOut().catch(() => {});
    return para(req, `/entrar?erro=${row.status === "suspenso" ? "suspensa" : "inativa"}`);
  }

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
      detalhes: "Login pelo link de redefinição de senha",
    },
  ).catch(() => {});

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
