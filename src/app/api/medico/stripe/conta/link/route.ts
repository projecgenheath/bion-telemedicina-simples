import type { NextRequest } from "next/server";
import { exigirPapel } from "@/lib/server/auth";
import { ok, falha } from "@/lib/server/http";
import { linkOnboardingMedico, respostaErroConnect } from "@/lib/server/stripe-connect-medico";

/**
 * POST /api/medico/stripe/conta/link — link de onboarding do Stripe para o
 * PRÓPRIO médico (cria a conta antes, se faltar). Link de uso único e curto:
 * o front redireciona na hora.
 */
export async function POST(req: NextRequest) {
  try {
    const medico = await exigirPapel("MEDICO");
    const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || req.nextUrl.origin;
    return ok(await linkOnboardingMedico({ id: medico.id, email: medico.email }, base));
  } catch (e) {
    // Sem isto a causa real (país da conta, perfil da plataforma, rede) some:
    // só o 503 genérico chegava ao app. Nunca há chave no texto do Stripe.
    const x = e as { code?: string; type?: string; message?: string; raw?: { message?: string } } | null;
    console.error(
      "[stripe-connect] link do médico falhou:",
      (x?.code ?? x?.type ?? "sem_codigo").slice(0, 80),
      (x?.raw?.message ?? x?.message ?? "").slice(0, 300),
    );
    return respostaErroConnect(e) ?? falha(e);
  }
}
