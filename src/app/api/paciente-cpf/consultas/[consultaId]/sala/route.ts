import type { NextRequest } from "next/server";
import { exigirSalaDoPortal, rotaDoPortal } from "@/lib/server/acesso-paciente-portal";
import { salaGet, salaPost } from "@/lib/server/sala-teleconsulta";

export const dynamic = "force-dynamic";

/** Sala de vídeo da consulta desta pessoa: mesma sinalização do app e do link. Sem canal Realtime (exige login). */
export const GET = rotaDoPortal<NextRequest, { consultaId: string }>(async (req, { consultaId }) => {
  const s = await exigirSalaDoPortal(consultaId);
  if (s instanceof Response) return s;
  return salaGet(req, s.consulta.id, s.usuario, { semCanal: true });
});

export const POST = rotaDoPortal<NextRequest, { consultaId: string }>(async (req, { consultaId }) => {
  const s = await exigirSalaDoPortal(consultaId);
  if (s instanceof Response) return s;
  return salaPost(req, s.consulta.id, s.usuario);
});
