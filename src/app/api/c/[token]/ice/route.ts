import { exigirSalaDoLink, rotaDoLink } from "@/lib/server/acesso-paciente-link";
import { iceDaSala } from "@/lib/server/ice-sala";

export const dynamic = "force-dynamic";

/** GET /api/c/[token]/ice — STUN/TURN só da consulta da sessão, com a sala aberta e paga. */
export const GET = rotaDoLink(async (_req, { token }) => {
  const s = await exigirSalaDoLink(token);
  if (s instanceof Response) return s;
  return iceDaSala(s.consulta.id, s.usuario);
});
