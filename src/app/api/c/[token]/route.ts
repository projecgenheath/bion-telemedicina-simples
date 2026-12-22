import { NextResponse } from "next/server";
import { aceitePendenteDoLink, exigirSessaoDoLink, rotaDoLink } from "@/lib/server/acesso-paciente-link";
import { estadoJanelaSala, janelaSala } from "@/lib/janela-sala";
import { prazoPagamento } from "@/lib/reserva-consulta-logica";

export const dynamic = "force-dynamic";

/** GET /api/c/[token] — resumo da consulta para a tela do link (whitelist; sem CPF nem dado clínico). */
export const GET = rotaDoLink(async (_req, { token }) => {
  const s = await exigirSessaoDoLink(token);
  const c = s.consulta;
  const { abreEm, fechaEm } = janelaSala(c.dataInicio);
  return NextResponse.json({
    agoraServidor: new Date().toISOString(),
    paciente: s.paciente.nomeCompleto.split(" ")[0],
    aceitePendente: await aceitePendenteDoLink(s),
    consulta: {
      id: c.id,
      medico: c.medico.nome,
      crm: c.medico.perfilMedico?.crm ?? null,
      especialidade: c.especialidade,
      dataInicio: c.dataInicio.toISOString(),
      valor: c.valor,
      status: c.status,
      pago: c.pago,
      reservaExpiraEm:
        !c.pago && c.status === "em_espera"
          ? prazoPagamento(c).toISOString()
          : null,
    },
    sala: {
      estado: estadoJanelaSala(c.dataInicio, Date.now()),
      abreEm: new Date(abreEm).toISOString(),
      fechaEm: new Date(fechaEm).toISOString(),
    },
  });
});
