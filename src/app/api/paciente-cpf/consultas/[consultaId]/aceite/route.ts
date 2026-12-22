import type { NextRequest } from "next/server";
import { aceitarTeleconsulta } from "@/lib/server/aceite-teleconsulta";
import { exigirConsultaDoPortal, rotaDoPortal } from "@/lib/server/acesso-paciente-portal";

export const dynamic = "force-dynamic";

/** POST /api/paciente-cpf/consultas/[consultaId]/aceite — mesmo texto, versão e registro do aceite do link. */
export const POST = rotaDoPortal<NextRequest, { consultaId: string }>(async (req, { consultaId }) =>
  aceitarTeleconsulta(req, await exigirConsultaDoPortal(consultaId), "portal"),
);
