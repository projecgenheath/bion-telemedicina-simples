import { NextResponse } from "next/server";
import { aceitePendenteDoLink, exigirSessaoDoLink, resumoConsultaPaciente, rotaDoLink } from "@/lib/server/acesso-paciente-link";

export const dynamic = "force-dynamic";

/** GET /api/c/[token] — resumo da consulta para a tela do link (whitelist; sem CPF nem dado clínico). */
export const GET = rotaDoLink(async (_req, { token }) => {
  const s = await exigirSessaoDoLink(token);
  return NextResponse.json({
    agoraServidor: new Date().toISOString(),
    paciente: s.paciente.nomeCompleto.split(" ")[0],
    aceitePendente: await aceitePendenteDoLink(s),
    ...resumoConsultaPaciente(s.consulta),
  });
});
