import { NextResponse } from "next/server";
import { supabaseAnonKey, supabaseConfigurado, supabaseUrl } from "@/lib/supabase/env";

/**
 * GET /api/auth/provedores — o login com Google está ligado no Supabase?
 * Lê o /auth/v1/settings (público) no servidor (a CSP do app não deixa o
 * navegador chamar o supabase.co por https). O botão "Continuar com Google"
 * só aparece quando o provedor estiver ativo — sem mudar código nem env.
 * NEXT_PUBLIC_LOGIN_GOOGLE=1 / 0 força ligado / desligado (testes).
 */
export async function GET() {
  const forcado = process.env.NEXT_PUBLIC_LOGIN_GOOGLE;
  if (forcado === "1" || forcado === "0") return NextResponse.json({ google: forcado === "1" });
  if (!supabaseConfigurado()) return NextResponse.json({ google: false });
  try {
    const r = await fetch(`${supabaseUrl()}/auth/v1/settings`, {
      headers: { apikey: supabaseAnonKey() },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 300 },
    });
    const j = (r.ok ? await r.json() : null) as { external?: { google?: boolean } } | null;
    return NextResponse.json(
      { google: Boolean(j?.external?.google) },
      { headers: { "Cache-Control": "public, max-age=300" } },
    );
  } catch {
    return NextResponse.json({ google: false });
  }
}
