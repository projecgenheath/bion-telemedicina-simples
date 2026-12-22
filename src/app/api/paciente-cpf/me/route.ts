import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { finalidadeTeleconsultaLink } from "@/lib/acesso-paciente-link";
import { cpfMascarado, documentoLiberadoNoPortal, JANELA_CONSULTAS_RECENTES_DIAS } from "@/lib/acesso-paciente-portal";
import { resumoConsultaPaciente } from "@/lib/server/acesso-paciente-link";
import {
  contextoDaConsulta,
  exigirSessaoPortal,
  filtroDocumentosDoDono,
  filtroDoDono,
  rotaDoPortal,
  SELECT_CONSULTA_PORTAL,
} from "@/lib/server/acesso-paciente-portal";
import { aceiteVigentePendente } from "@/lib/server/aceite-termos";
import { prazoPagamento } from "@/lib/reserva-consulta-logica";
import { avaliarElegibilidade } from "@/lib/stripe-checkout-logica";

export const dynamic = "force-dynamic";

/**
 * GET /api/paciente-cpf/me — nome, CPF mascarado, consultas (futuras, em
 * andamento e dos últimos 90 dias) e receitas/atestados recentes. Whitelist:
 * sem CPF em claro, queixa, evolução nem conteúdo de documento.
 */
export const GET = rotaDoPortal(async () => {
  const s = await exigirSessaoPortal();
  const agora = new Date();
  const [consultas, documentos] = await Promise.all([
    db.consulta.findMany({
      where: {
        OR: filtroDoDono(s.dono),
        dataInicio: { gte: new Date(agora.getTime() - JANELA_CONSULTAS_RECENTES_DIAS * 86_400_000) },
      },
      orderBy: { dataInicio: "desc" },
      take: 60,
      select: SELECT_CONSULTA_PORTAL,
    }),
    db.documento.findMany({
      where: filtroDocumentosDoDono(s.dono, agora),
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true, tipo: true, titulo: true, status: true, createdAt: true, pacienteId: true,
        consulta: { select: { pacienteId: true, pacienteSemContaId: true } },
      },
    }),
  ]);

  // Aceite em lote: termos por usuário e teleconsulta por consulta.
  const usuarios = [...new Set(consultas.map((c) => c.pacienteId))];
  const [termos, aceites] = await Promise.all([
    Promise.all(usuarios.map(async (id) => [id, await aceiteVigentePendente(id, "PACIENTE")] as const)),
    db.consentimento.findMany({
      where: {
        quem: { in: usuarios },
        aceito: true,
        finalidade: { in: consultas.map((c) => finalidadeTeleconsultaLink(c.id)) },
      },
      select: { quem: true, finalidade: true },
    }),
  ]);
  const termosPendentes = new Map(termos);
  const aceitou = new Set(aceites.map((a) => `${a.quem}|${a.finalidade}`));

  return NextResponse.json({
    agoraServidor: agora.toISOString(),
    paciente: { nome: s.nome, cpf: cpfMascarado(s.cpfUltimos4) },
    consultas: consultas.map((c) => {
      const { usuario } = contextoDaConsulta(s, c);
      const aceitePendente =
        !!termosPendentes.get(c.pacienteId) || !aceitou.has(`${c.pacienteId}|${finalidadeTeleconsultaLink(c.id)}`);
      const resumo = resumoConsultaPaciente(c, agora);
      return {
        ...resumo,
        aceitePendente,
        podePagar:
          c.cobranca !== "externa" &&
          prazoPagamento(c).getTime() > agora.getTime() &&
          avaliarElegibilidade(c, usuario.id, agora.getTime()).ok,
        podeEntrar: c.pago && ["confirmada", "em_espera"].includes(c.status) && resumo.sala.estado === "aberta",
      };
    }),
    documentos: documentos
      .filter((d) => documentoLiberadoNoPortal(d, s.dono, agora))
      .map((d) => ({
        id: d.id,
        tipo: d.tipo,
        titulo: d.titulo,
        cancelado: d.status === "cancelado",
        criadoEm: d.createdAt.toISOString(),
      })),
  });
});
