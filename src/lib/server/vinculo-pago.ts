import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

/**
 * Vínculo PAGO médico↔paciente: o médico só lê o histórico do paciente (exames,
 * documentos, medições, arquivos, evoluções de outros médicos) a partir do
 * momento em que o paciente paga. Duas formas de pagamento reconhecidas:
 *  1. Consulta deste médico com este paciente com `pago = true` e status
 *     diferente de cancelada (inclui consulta futura já paga e retorno grátis,
 *     que nasce `pago = true`). Consulta paga e depois cancelada NÃO abre o
 *     histórico (mesma cláusula do lado do paciente).
 *  2. Renovação de receita por mensagem (Pagamento sem consulta, 20261020b):
 *     PedidoRenovacao deste médico com Pagamento `confirmado` e pedido ainda
 *     válido (pendente, renovada ou chamada_marcada). Recusada (reembolso
 *     integral), cancelada e aguardando_pagamento não contam.
 * Só o papel MÉDICO usa este critério; paciente e admin não mudam.
 */
export const STATUS_PEDIDO_RENOVACAO_PAGO = ["pendente", "renovada", "chamada_marcada"] as const;

/** Filtro de Consulta: consultas do médico já pagas e não canceladas. */
export function whereConsultaPagaDoMedico(medicoId: string): Prisma.ConsultaWhereInput {
  return { medicoId, pago: true, status: { not: "cancelada" } };
}

/** Filtro de PedidoRenovacao: renovações do médico com pagamento confirmado. */
export function wherePedidoRenovacaoPagoDoMedico(medicoId: string): Prisma.PedidoRenovacaoWhereInput {
  return {
    medicoId,
    status: { in: [...STATUS_PEDIDO_RENOVACAO_PAGO] },
    pagamento: { status: "confirmado" },
  };
}

/** Filtro de User (paciente): tem vínculo pago com o médico. */
export function wherePacienteComVinculoPago(medicoId: string): Prisma.UserWhereInput {
  return {
    OR: [
      { consultasComoPaciente: { some: whereConsultaPagaDoMedico(medicoId) } },
      { pedidosRenovacaoFeitos: { some: wherePedidoRenovacaoPagoDoMedico(medicoId) } },
    ],
  };
}

/** Ids dos pacientes com vínculo pago com o médico. */
export async function idsPacientesComVinculoPago(medicoId: string): Promise<string[]> {
  const [consultas, renovacoes] = await Promise.all([
    db.consulta.findMany({ where: whereConsultaPagaDoMedico(medicoId), select: { pacienteId: true }, distinct: ["pacienteId"] }),
    db.pedidoRenovacao.findMany({ where: wherePedidoRenovacaoPagoDoMedico(medicoId), select: { pacienteId: true }, distinct: ["pacienteId"] }),
  ]);
  return [...new Set([...consultas.map((c) => c.pacienteId), ...renovacoes.map((r) => r.pacienteId)])];
}

/** O médico tem vínculo pago com este paciente? */
export async function medicoTemVinculoPago(medicoId: string, pacienteId: string): Promise<boolean> {
  const [c, r] = await Promise.all([
    db.consulta.findFirst({ where: { ...whereConsultaPagaDoMedico(medicoId), pacienteId }, select: { id: true } }),
    db.pedidoRenovacao.findFirst({ where: { ...wherePedidoRenovacaoPagoDoMedico(medicoId), pacienteId }, select: { id: true } }),
  ]);
  return c !== null || r !== null;
}
