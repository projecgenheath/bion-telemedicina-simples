import type { NextRequest } from "next/server";
import { exigirAceiteDoLink, exigirSessaoDoLink, rotaDoLink } from "@/lib/server/acesso-paciente-link";
import { abrirCheckoutDoLink } from "@/lib/server/checkout-paciente-link";
import { limitarAsync, resposta429 } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

/** POST /api/c/[token]/checkout → { url } da página do Stripe. O valor vem sempre do banco. */
export const POST = rotaDoLink<NextRequest>(async (req, { token }) => {
  const s = await exigirSessaoDoLink(token);
  await exigirAceiteDoLink(s);
  const limite = await limitarAsync(`c-checkout:${s.consulta.id}`, 10, 60_000);
  if (!limite.permitido) return resposta429(limite.restanteSeg);
  return abrirCheckoutDoLink(req, token, s);
});
