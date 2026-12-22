import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { OPCOES_TX_TRAVA } from "@/lib/server/bloqueio-agenda";
import { hashCpf } from "@/lib/server/cofre";
import {
  calcularExpiracaoVinculo,
  captadorPodeAgendar,
  COMISSAO_CAPTADOR_BPS,
  comissaoCaptadorCentavos,
} from "@/lib/captadores-modelo";

/* ------------------------------------------------------------------ */
/* Captadores (PR 7) — vínculo de 12 meses e comissão automática.       */
/*                                                                     */
/* Regras do Alisson (22/12/2026):                                      */
/*  - o vínculo nasce "reservado" no agendamento e vira "ativo" no 1º   */
/*    pagamento confirmado, por 12 meses (nunca é estendido);           */
/*  - "Manter 50% dos 15% brutos (7,5% fixo; BION absorve o Stripe)":   */
/*    750 bps sobre o valor BRUTO de toda consulta paga do mesmo CPF    */
/*    dentro dos 12 meses, mesmo agendada direto pelo paciente;         */
/*  - consulta cancelada, reembolsada ou contestada não gera comissão.  */
/*                                                                     */
/* Regras de implementação:                                             */
/*  - o captador precisa estar "aprovado" NO MOMENTO do pagamento, para */
/*    ativar a reserva e para receber. Suspenso/rejeitado: não gera     */
/*    comissão (fica auditado); a carteira ativa continua contando;     */
/*  - QUALQUER reembolso efetivo estorna a comissão inteira, inclusive  */
/*    o parcial: hoje ele só existe em consulta cancelada com multa;    */
/*  - reembolso não desfaz o vínculo já ativado;                        */
/*  - consulta de clínica e renovação sem consulta ficam fora.          */
/* Tudo roda na transação de quem chama; repetir não duplica nada.      */
/* ------------------------------------------------------------------ */

type Tx = Prisma.TransactionClient;

/** Mesma chave do POST /api/captador/consultas: serializa a carteira do CPF. */
async function travarCpf(tx: Tx, cpfHash: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"captador-cpf:" + cpfHash}::text))`;
}

/** Serializa estorno, criação, pagamento e cancelamento de lote do captador. */
export async function travarRepasseCaptador(tx: Tx, captadorId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"captador-repasse:" + captadorId}::text))`;
}

async function auditar(tx: Tx, acao: string, severidade: "info" | "warning", consultaId: string, detalhes: string) {
  await tx.auditLog.create({
    data: {
      acao,
      categoria: "pagamento",
      severidade,
      usuarioNome: "Sistema",
      role: "SISTEMA",
      entidade: "consulta",
      entidadeId: consultaId,
      detalhes,
    },
  });
}

/** CPF digitado na conta do paciente. Cofre sem chave não pode travar o pagamento. */
function hashCpfDaConta(cpf: string | null | undefined): string | null {
  if (!cpf) return null;
  try {
    return hashCpf(cpf);
  } catch (e) {
    console.error("[captador] CPF da conta sem hash:", e instanceof Error ? e.message : "erro");
    return null;
  }
}

export type ResultadoCreditoCaptador =
  | "sem_consulta"
  | "fora_do_escopo"
  | "ja_registrada"
  | "sem_cpf"
  | "sem_vinculo"
  | "captador_nao_aprovado"
  | "creditada";

/**
 * Pagamento confirmado → expira a carteira vencida, ativa a reserva desta
 * consulta (se não houver carteira vigente) e credita os 7,5%.
 * Chamar na MESMA transação que confirma o pagamento.
 */
export async function creditarComissaoCaptador(
  tx: Tx,
  pagamentoId: string,
  agora: Date = new Date(),
): Promise<ResultadoCreditoCaptador> {
  const p = await tx.pagamento.findUnique({
    where: { id: pagamentoId },
    select: {
      id: true,
      status: true,
      valor: true,
      gatewayRef: true,
      consulta: {
        select: {
          id: true,
          status: true,
          valor: true,
          clinicaId: true,
          captadorId: true,
          vinculoCaptadorId: true,
          pacienteSemConta: { select: { cpfHash: true } },
          vinculoCaptador: { select: { cpfHash: true } },
          paciente: { select: { perfilPaciente: { select: { cpf: true } } } },
        },
      },
    },
  });
  const c = p?.consulta;
  if (!p || !c) return "sem_consulta";
  // Troca de médico na espera: o Pagamento da consulta nova é só a diferença
  // (ou zero); o bruto da consulta é o valor dela.
  const baseCalculoCentavos = Math.round((p.gatewayRef?.startsWith("espera:") ? c.valor : p.valor) * 100);
  if (p.status !== "confirmado" || c.status === "cancelada" || c.clinicaId || baseCalculoCentavos <= 0) {
    return "fora_do_escopo";
  }

  const existente = await tx.comissaoCaptador.findUnique({ where: { consultaId: c.id }, select: { id: true } });
  if (existente) return "ja_registrada";

  const cpfHash =
    c.pacienteSemConta?.cpfHash ?? c.vinculoCaptador?.cpfHash ?? hashCpfDaConta(c.paciente.perfilPaciente?.cpf);
  if (!cpfHash) return "sem_cpf";
  await travarCpf(tx, cpfHash);

  await tx.vinculoCaptadorPaciente.updateMany({
    where: { cpfHash, status: "ativo", expiraEm: { lte: agora } },
    data: { status: "expirado" },
  });
  const select = { id: true, captadorId: true, captador: { select: { status: true } } } as const;
  let vinculo = await tx.vinculoCaptadorPaciente.findFirst({
    where: { cpfHash, status: "ativo", expiraEm: { gt: agora } },
    select,
  });
  const jaAtivo = !!vinculo;
  if (!vinculo && c.vinculoCaptadorId) {
    vinculo = await tx.vinculoCaptadorPaciente.findFirst({
      where: { id: c.vinculoCaptadorId, cpfHash, status: "reservado" },
      select,
    });
  }
  if (!vinculo && c.captadorId) {
    vinculo = await tx.vinculoCaptadorPaciente.findFirst({
      where: { captadorId: c.captadorId, cpfHash, status: "reservado" },
      orderBy: { reservadoEm: "desc" },
      select,
    });
  }
  if (!vinculo) return "sem_vinculo";

  if (!captadorPodeAgendar(vinculo.captador.status)) {
    await auditar(
      tx,
      "CAPTADOR_COMISSAO_NAO_GERADA",
      "warning",
      c.id,
      `Captador ${vinculo.captadorId} com status ${vinculo.captador.status} no pagamento ${p.id}: sem comissão`,
    );
    return "captador_nao_aprovado";
  }

  if (!jaAtivo) {
    await tx.vinculoCaptadorPaciente.updateMany({
      where: { id: vinculo.id, status: "reservado" },
      data: { status: "ativo", ativadoEm: agora, expiraEm: calcularExpiracaoVinculo(agora) },
    });
    await tx.vinculoCaptadorPaciente.updateMany({
      where: { id: vinculo.id, consultaOrigemId: null },
      data: { consultaOrigemId: c.id },
    });
    await tx.vinculoCaptadorPaciente.updateMany({
      where: { cpfHash, status: "reservado", id: { not: vinculo.id } },
      data: {
        status: "cancelado",
        canceladoEm: agora,
        motivoCancelamento: "Outra reserva deste paciente foi ativada no primeiro pagamento",
      },
    });
  }
  await tx.consulta.updateMany({
    where: { id: c.id, captadorId: null, vinculoCaptadorId: null },
    data: { captadorId: vinculo.captadorId, vinculoCaptadorId: vinculo.id },
  });

  const valorCentavos = comissaoCaptadorCentavos(baseCalculoCentavos);
  await tx.comissaoCaptador.create({
    data: {
      captadorId: vinculo.captadorId,
      consultaId: c.id,
      pagamentoId: p.id,
      vinculoId: vinculo.id,
      baseCalculoCentavos,
      percentualBps: COMISSAO_CAPTADOR_BPS,
      valorCentavos,
      status: "confirmada",
      confirmadaEm: agora,
    },
  });
  await auditar(
    tx,
    "CAPTADOR_COMISSAO_CONFIRMADA",
    "info",
    c.id,
    `Captador ${vinculo.captadorId}: ${valorCentavos} centavos (750 bps de ${baseCalculoCentavos})${jaAtivo ? "" : "; vínculo de 12 meses ativado"}`,
  );
  return "creditada";
}

export type ResultadoEstornoCaptador = "sem_comissao" | "ja_estornada" | "estornada" | "estornada_apos_paga";

/**
 * Estorna a comissão da consulta (cancelamento, reembolso ou chargeback).
 *  - em lote ABERTO: sai do lote e o total é recalculado (lote vazio é cancelado);
 *  - já PAGA: vira "estornada" mas mantém pagaEm e o lote pago intactos — é o
 *    registro do valor a recuperar do captador, sem reescrever o que foi pago.
 */
export async function estornarComissaoCaptador(
  tx: Tx,
  consultaId: string,
  motivo: string,
  agora: Date = new Date(),
): Promise<ResultadoEstornoCaptador> {
  const dono = await tx.comissaoCaptador.findUnique({ where: { consultaId }, select: { captadorId: true } });
  if (!dono) return "sem_comissao";
  await travarRepasseCaptador(tx, dono.captadorId);
  const c = await tx.comissaoCaptador.findUnique({
    where: { consultaId },
    select: { id: true, status: true, valorCentavos: true, repasseCaptadorId: true },
  });
  if (!c) return "sem_comissao";
  if (c.status === "estornada") return "ja_estornada";
  const paga = c.status === "paga";
  await tx.comissaoCaptador.update({
    where: { id: c.id },
    data: {
      status: "estornada",
      estornadaEm: agora,
      motivoEstorno: paga ? `${motivo} (depois do repasse pago)` : motivo,
      ...(paga ? {} : { repasseCaptadorId: null }),
    },
  });
  if (!paga && c.repasseCaptadorId) await recalcularLoteAberto(tx, c.repasseCaptadorId, agora);
  await auditar(
    tx,
    paga ? "CAPTADOR_COMISSAO_ESTORNADA_APOS_PAGA" : "CAPTADOR_COMISSAO_ESTORNADA",
    paga ? "warning" : "info",
    consultaId,
    `Captador ${dono.captadorId}: ${c.valorCentavos} centavos — ${motivo}${paga ? `; já paga no repasse ${c.repasseCaptadorId}, valor a recuperar` : ""}`,
  );
  return paga ? "estornada_apos_paga" : "estornada";
}

async function recalcularLoteAberto(tx: Tx, repasseId: string, agora: Date) {
  const soma = await tx.comissaoCaptador.aggregate({
    where: { repasseCaptadorId: repasseId },
    _sum: { valorCentavos: true },
    _count: { _all: true },
  });
  const quantidade = soma._count._all;
  await tx.repasseCaptador.updateMany({
    where: { id: repasseId, status: "aberto" },
    data: {
      valorTotalCentavos: soma._sum.valorCentavos ?? 0,
      quantidadeConsultas: quantidade,
      ...(quantidade === 0
        ? { status: "cancelado", canceladoEm: agora, observacao: "Cancelado automaticamente: todas as comissões do lote foram estornadas" }
        : {}),
    },
  });
}

/**
 * Aviso de reembolso do Stripe: cobre o que foi devolvido direto no painel do
 * Stripe, sem Reembolso da BION. O que nasce no app já estornou na criação.
 */
export async function estornarComissaoPorReembolsoStripe(evento: {
  type: string;
  data: { object: unknown };
}): Promise<ResultadoEstornoCaptador> {
  const o = evento.data.object as {
    id?: string;
    status?: string | null;
    charge?: string | { id: string } | null;
    payment_intent?: string | { id: string } | null;
  };
  const daCobranca = evento.type === "charge.refunded";
  if (!daCobranca && (evento.type === "refund.failed" || o.status === "failed" || o.status === "canceled")) return "sem_comissao";
  const id = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id);
  const chargeId = daCobranca ? o.id : id(o.charge);
  const intentId = id(o.payment_intent);
  const or = [
    ...(chargeId ? [{ stripeChargeId: chargeId }] : []),
    ...(intentId ? [{ stripePaymentIntentId: intentId }] : []),
  ];
  // Multa de remarcação tem cobrança própria, sem Pagamento: não cai aqui.
  const p = or.length ? await db.pagamento.findFirst({ where: { OR: or }, select: { consultaId: true } }) : null;
  const consultaId = p?.consultaId;
  if (!consultaId) return "sem_comissao";
  return db.$transaction((tx) => estornarComissaoCaptador(tx, consultaId, "reembolso no Stripe"), OPCOES_TX_TRAVA);
}

/**
 * Chargeback: estorna quando o dinheiro foi contestado de fato. Consulta prévia
 * do banco ("warning_*", sem débito) e disputa ganha não estornam. Disputa ganha
 * depois do estorno não refaz a comissão ("estornada" é estado final).
 */
export function disputaEstornaComissao(statusStripe: string): boolean {
  return statusStripe !== "won" && !statusStripe.startsWith("warning_");
}

export async function estornarComissaoPorDisputa(stripeDisputeId: string): Promise<ResultadoEstornoCaptador> {
  const cb = await db.chargeback.findUnique({
    where: { stripeDisputeId },
    select: { statusStripe: true, pagamentoId: true, consultaId: true },
  });
  // Sem pagamentoId é multa de remarcação: não mexe na comissão da consulta.
  if (!cb?.pagamentoId || !cb.consultaId || !disputaEstornaComissao(cb.statusStripe)) return "sem_comissao";
  const consultaId = cb.consultaId;
  return db.$transaction(async (tx) => {
    // Trocada na espera do médico: o cartão contestado também pagou a consulta nova.
    const novas = await tx.consulta.findMany({
      where: { consultaOrigemId: consultaId, pagamento: { gatewayRef: { startsWith: "espera:" } } },
      select: { id: true },
    });
    for (const n of novas) await estornarComissaoCaptador(tx, n.id, "chargeback");
    return estornarComissaoCaptador(tx, consultaId, "chargeback");
  }, OPCOES_TX_TRAVA);
}
