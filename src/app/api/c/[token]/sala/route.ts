import type { NextRequest } from "next/server";
import { exigirSalaDoLink, rotaDoLink } from "@/lib/server/acesso-paciente-link";
import { salaGet, salaPost } from "@/lib/server/sala-teleconsulta";

export const dynamic = "force-dynamic";

/**
 * Sinalização da videochamada para o paciente do link. O id da consulta vem
 * da SESSÃO, nunca da URL ou do corpo: não há como apontar para outra sala.
 * Sem o canal Realtime (ele exige login no Supabase): o paciente usa o polling.
 */
export const GET = rotaDoLink<NextRequest>(async (req, { token }) => {
  const s = await exigirSalaDoLink(token);
  if (s instanceof Response) return s;
  return salaGet(req, s.consulta.id, s.usuario, { semCanal: true });
});

export const POST = rotaDoLink<NextRequest>(async (req, { token }) => {
  const s = await exigirSalaDoLink(token);
  if (s instanceof Response) return s;
  return salaPost(req, s.consulta.id, s.usuario);
});
