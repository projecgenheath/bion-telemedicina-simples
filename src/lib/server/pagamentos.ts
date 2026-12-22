import "server-only";
import crypto from "crypto";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { OPCOES_TX_TRAVA } from "@/lib/server/bloqueio-agenda";
import { creditarComissaoCaptador } from "@/lib/server/captador-comissoes";
import { criarReembolsoPorPagamento, snapshotComissaoVigente } from "@/lib/server/financeiro";

/* ------------------------------------------------------------------ */
/* Pagamentos — confirmação EXCLUSIVAMENTE server-side                 */
/*                                                                     */
/* O cliente NUNCA define `pago`. A cobrança nasce "pendente" e é      */
/* confirmada por:                                                     */
/*  1) webhook do gateway real — POST /api/pagamentos/webhook com      */
/*     assinatura HMAC-SHA256 (BION_PAGAMENTO_WEBHOOK_SECRET); ou      */
/*  2) gateway simulado (demonstração) — o próprio servidor confirma   */
/*     pela mesma função abaixo quando NÃO há segredo configurado.     */
/* ------------------------------------------------------------------ */

// Só cartão (checkout Stripe): o app não cobra por Pix. A coluna
// Pagamento.metodo continua String (linhas antigas podem ter "pix").
export type MetodoPagamento = "cartao";

/** Motivo do reembolso integral do pagamento que chega com a consulta já cancelada (N-01). */
export const MOTIVO_REEMBOLSO_PAGAMENTO_APOS_CANCELAMENTO = "pagamento_apos_cancelamento";

/**
 * N-01: o pagamento chegou (webhook) com a consulta JÁ cancelada — ex.: o
 * paciente cancelou com o checkout aberto e pagou depois, ou o expire da
 * sessão falhou. Como na renovação (confirmarPagamentoRenovacao), o dinheiro
 * capturado volta integral, sem multa.
 *
 * Só "cancelada": é o único status que libera o horário SEM atendimento antes
 * do horário. "aguardando_reagendamento" só existe com consulta já paga
 * (statusAposFalhaDoMedico), e "concluida"/"falta_paciente" são depois do
 * horário — caem na trava do horário vencido acima, que deixa o pagamento
 * pendente e auditado (sem reembolso duplicado aqui).
 * Pagamento com gatewayRef (ex.: "espera:" da sala de espera) tem fluxo
 * próprio de pagamento tardio (confirmarRemarcacaoEspera) e fica de fora.
 * Só via webhook: o "simulado" do admin (marcar pago) não muda.
 */
export function deveReembolsarPagamentoTardio(
  p: { gatewayRef: string | null; consulta: { status: string } | null },
  via: "webhook" | "simulado",
): boolean {
  return via === "webhook" && !p.gatewayRef && p.consulta?.status === "cancelada";
}

export type PagamentoWire = {
  id: string;
  consultaId: string | null;
  valor: number;
  metodo: string;
  status: string;
  via: string;
  criadoEm: string;
  confirmadoEm: string | null;
};

/** Cria a cobrança pendente de uma consulta (idempotente por consulta). */
export async function criarCobranca(
  consultaId: string,
  valor: number,
  metodo: MetodoPagamento,
  gatewayRef?: string,
) {
  const existente = await db.pagamento.findUnique({ where: { consultaId } });
  if (existente) return existente;
  return db.pagamento.create({
    data: {
      consultaId,
      valor: Math.max(0, Math.round(valor * 100) / 100),
      metodo,
      status: "pendente",
      via: "webhook",
      ...(gatewayRef ? { gatewayRef } : {}),
    },
  });
}

/**
 * Confirma um pagamento (idempotente): marca confirmado e PAGA + CONFIRMA a consulta.
 *
 * Regra do produto: o pagamento é o que CONFIRMA a consulta no agenda —
 * o servidor impõe isso aqui, valendo para o gateway simulado (demo) e para
 * o webhook real. Status só muda se a consulta ainda estiver aguardando
 * ("em_espera" ou legado "pendente_anamnese"); nunca reintroduz consultas
 * canceladas/concluídas.
 */
export async function confirmarPagamento(pagamentoId: string, via: "webhook" | "simulado") {
  return (await confirmarPagamentoSeMudou(pagamentoId, via)).pagamento;
}

/**
 * Igual a confirmarPagamento, mas diz se ESTA chamada confirmou (`mudou`).
 * A troca para "confirmado" é um updateMany condicional (status ≠ confirmado):
 * com duas chamadas simultâneas só uma tem count === 1 e só ela mexe na consulta.
 *
 * Trava do horário (C1): se a consulta é de um horário que já passou, NÃO
 * confirma — nem o pagamento nem a consulta (sem `pago`, sem promoção a
 * "confirmada"). Vale para todos os chamadores (webhook Stripe, webhook
 * HMAC e gateway simulado).
 */
export async function confirmarPagamentoSeMudou(pagamentoId: string, via: "webhook" | "simulado") {
  const p = await db.pagamento.findUnique({
    where: { id: pagamentoId },
    include: { consulta: true },
  });
  if (!p) return { pagamento: null, mudou: false };
  if (p.status === "confirmado") return { pagamento: p, mudou: false }; // reentrega do webhook: no-op
  // O dinheiro pode ter sido capturado por uma consulta vencida (ex.: sessão
  // de checkout aberta antes do horário e paga depois). Como na divergência
  // de valor do webhook Stripe, nada é confirmado: o pagamento fica
  // "pendente", a consulta não é promovida, e a divergência fica auditada
  // como crítica para o financeiro tratar o reembolso — sem fluxo novo aqui.
  if (p.consulta && p.consulta.dataInicio.getTime() <= Date.now()) {
    await registrarAudit(null, {
      acao: "PAGAMENTO_CONSULTA_VENCIDA",
      categoria: "pagamento",
      severidade: "critical",
      entidade: "pagamento",
      entidadeId: p.id,
      detalhes: `Pagamento de consulta com horário já passado (${p.consulta.dataInicio.toISOString()}) — não confirmado; reembolso a tratar`,
    });
    return { pagamento: p, mudou: false };
  }
  const statusConsulta: "confirmada" | undefined =
    p.consulta && (p.consulta.status === "em_espera" || p.consulta.status === "pendente_anamnese")
      ? "confirmada"
      : undefined;
  const reembolsar = deveReembolsarPagamentoTardio(p, via);
  let reembolsoId: string | null = null;
  const mudou = await db.$transaction(async (tx) => {
    const r = await tx.pagamento.updateMany({
      where: { id: p.id, status: { not: "confirmado" } },
      data: { status: "confirmado", via, confirmadoEm: new Date() },
    });
    if (r.count !== 1) return false;
    // Snapshot da comissão da BION (taxa vigente na confirmação: 15% desde
    // 22/12/2026). Só se ainda não houver snapshot — pagamentos confirmados
    // antes da virada já têm 10% gravado pela migração e nunca são reescritos.
    await tx.pagamento.updateMany({
      where: { id: p.id, comissaoBionPct: null },
      data: snapshotComissaoVigente(p.valor),
    });
    // Pagamento sem consulta (renovação só por mensagem, 20261020b): o vínculo
    // é PedidoRenovacao.pagamentoId; o webhook avança o pedido depois.
    if (p.consulta && p.consultaId) {
      await tx.consulta.update({
        where: { id: p.consultaId },
        // Cancelada continua cancelada (statusConsulta = undefined); pago=true
        // é o dinheiro que entrou — a tela do paciente mostra o reembolso.
        data: { pago: true, ...(statusConsulta ? { status: statusConsulta } : {}) },
      });
    }
    // Captadores: ativa a carteira de 12 meses e credita os 7,5% junto com a
    // confirmação (ou os dois gravam, ou nenhum). Cancelada não credita.
    await creditarComissaoCaptador(tx, p.id);
    // N-01: reembolso integral NA MESMA transação da confirmação. Reentrega do
    // webhook não chega aqui (status já confirmado → return lá em cima) e
    // criarReembolsoPorPagamento é idempotente por pagamento.
    if (reembolsar) {
      const reemb = await criarReembolsoPorPagamento(p.id, MOTIVO_REEMBOLSO_PAGAMENTO_APOS_CANCELAMENTO, tx, {
        multaCentavos: 0,
        solicitadoPor: "sistema",
      });
      reembolsoId = reemb?.id ?? null;
    }
    return true;
  }, OPCOES_TX_TRAVA);
  if (mudou && reembolsar && p.consulta) {
    await registrarAudit(null, {
      acao: "PAGAMENTO_CONSULTA_CANCELADA_REEMBOLSADO",
      categoria: "pagamento",
      severidade: "warning",
      entidade: "pagamento",
      entidadeId: p.id,
      detalhes: `Pagamento confirmado com a consulta ${p.consultaId} já cancelada — reembolso integral automático (reembolsoId=${reembolsoId ?? "já existente"})`,
    });
    await db.notificacao.create({
      data: {
        tipo: "agenda",
        titulo: "Pagamento devolvido",
        texto: `Recebemos um pagamento da consulta de ${p.consulta.especialidade}, que já estava cancelada. O valor será devolvido integralmente no mesmo cartão.`,
        usuarioId: p.consulta.pacienteId,
      },
    });
  }
  if (mudou && !reembolsar && statusConsulta === "confirmada" && p.consulta) {
    try {
      const { enviarEmailConsultaAgendadaUmaVez } = await import("@/lib/server/emails-agendados");
      await enviarEmailConsultaAgendadaUmaVez(p.consulta.id);
    } catch (e) {
      console.error("[email] consulta marcada:", e instanceof Error ? e.message : e);
    }
  }
  return { pagamento: await db.pagamento.findUnique({ where: { id: p.id } }), mudou };
}

/** Registra falha de pagamento (idempotente). */
export async function falharPagamento(pagamentoId: string, via: "webhook" | "simulado") {
  const p = await db.pagamento.findUnique({ where: { id: pagamentoId } });
  if (!p || p.status !== "pendente") return p;
  return db.pagamento.update({ where: { id: p.id }, data: { status: "falhou", via } });
}

export function paraWire(p: {
  id: string;
  consultaId: string | null;
  valor: number;
  metodo: string;
  status: string;
  via: string;
  criadoEm: Date;
  confirmadoEm: Date | null;
}): PagamentoWire {
  return {
    id: p.id,
    consultaId: p.consultaId,
    valor: p.valor,
    metodo: p.metodo,
    status: p.status,
    via: p.via,
    criadoEm: p.criadoEm.toISOString(),
    confirmadoEm: p.confirmadoEm ? p.confirmadoEm.toISOString() : null,
  };
}

/* ------------------------- webhook HMAC --------------------------- */

/** Verifica a assinatura HMAC-SHA256 do corpo bruto (hex). Constante-time. */
export function verificarAssinaturaWebhook(corpo: string, assinatura: string | null): boolean {
  const segredo = process.env.BION_PAGAMENTO_WEBHOOK_SECRET;
  if (!segredo || !assinatura) return false;
  const esperada = crypto.createHmac("sha256", segredo).update(corpo).digest("hex");
  const a = Buffer.from(esperada, "utf8");
  const b = Buffer.from(assinatura.trim().toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Modo do gateway de pagamento (P0 fail-closed):
 * - "webhook"     — BION_PAGAMENTO_WEBHOOK_SECRET definido; só confirma via HMAC
 * - "simulado"    — demo/dev, ou produção com BION_PAGAMENTO_SIMULADO=1 explícito
 * - "pendente"    — produção SEM secret e SEM flag de simulado: cria cobrança
 *                   mas NUNCA auto-confirma (evita consulta "paga" de graça)
 */
export function modoGateway(): "webhook" | "simulado" | "pendente" {
  if (process.env.BION_PAGAMENTO_WEBHOOK_SECRET?.trim()) return "webhook";
  const forcarSimulado = process.env.BION_PAGAMENTO_SIMULADO === "1";
  if (process.env.NODE_ENV === "production" && !forcarSimulado) return "pendente";
  return "simulado";
}

/** True somente quando o servidor pode confirmar cobrança sem webhook (demo). */
export function permiteConfirmacaoSimulada(): boolean {
  return modoGateway() === "simulado";
}
