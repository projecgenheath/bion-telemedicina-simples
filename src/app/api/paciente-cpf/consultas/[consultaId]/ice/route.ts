import { exigirSalaDoPortal, rotaDoPortal } from "@/lib/server/acesso-paciente-portal";
import { iceDaSala } from "@/lib/server/ice-sala";

export const dynamic = "force-dynamic";

/** GET /api/paciente-cpf/consultas/[consultaId]/ice — STUN/TURN só da consulta desta pessoa, com a sala aberta e paga. */
export const GET = rotaDoPortal<Request, { consultaId: string }>(async (_req, { consultaId }) => {
  const s = await exigirSalaDoPortal(consultaId);
  if (s instanceof Response) return s;
  return iceDaSala(s.consulta.id, s.usuario);
});
