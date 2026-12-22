import type { NextRequest } from "next/server";
import { aceitarTeleconsulta } from "@/lib/server/aceite-teleconsulta";
import { exigirSessaoDoLink, rotaDoLink } from "@/lib/server/acesso-paciente-link";

export const dynamic = "force-dynamic";

/** POST /api/c/[token]/aceite — termos + privacidade vigentes e o aceite de teleconsulta desta consulta. */
export const POST = rotaDoLink<NextRequest>(async (req, { token }) =>
  aceitarTeleconsulta(req, await exigirSessaoDoLink(token), "link"),
);
