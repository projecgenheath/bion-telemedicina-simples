import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { instanteNoFuso, partesNoFuso, quandoClinica } from "@/lib/server/fuso";
import {
  chaveTravaDia,
  conferirDiasEPausas,
  consultaEmHorarioVedado,
  conferirMedicoAtivoNaTransacao,
  diaBloqueado,
  diaIsoSaoPaulo,
  DURACAO_CONSULTA_MIN,
  ERRO_DIA_BLOQUEADO,
  ERRO_HORARIO_VEDADO,
  OPCOES_TX_TRAVA,
  travarDiaIso,
  type ClienteBanco,
} from "@/lib/server/bloqueio-agenda";
import { REEMBOLSO_MANUAL_PRAZO_DIAS, parseDataHora, prazoReembolsoManual } from "@/lib/server/dados";
import {
  normalizarGrade,
  horariosDoDia,
  gradeTotalmenteVazia,
  type GradeSemana,
} from "@/lib/grade-semana";
import { statusAposFalhaDoMedico } from "@/lib/atendimento-tipo";
import { REMARCACAO_PLATAFORMA_DIFERENCA_CENTAVOS } from "@/lib/espera-medico-logica";
import { estornarDescontoChargeback, type TxDesconto } from "@/lib/server/chargeback";
import { estornarComissaoCaptador } from "@/lib/server/captador-comissoes";

/* ------------------------------------------------------------------ */
/* Fase financeira: regras ÚNICAS de multa, reembolso e repasse.       */
/*                                                                     */
/* Tudo que o paciente vê como prévia (GET /api/consultas/[id]/        */
/* cancelamento) e tudo que o servidor grava (PATCH /api/consultas/    */
/* [id]) passa por estas funções, então a prévia nunca diverge do que  */
/* é cobrado. Valores novos em CENTAVOS (Int).                         */
/* ------------------------------------------------------------------ */

/* ---------- Regras decididas pelo Alisson (01/10/2026) ------------- */

/** Multa quando o PACIENTE cancela ou remarca perto da consulta. */
export const MULTA_PCT = 50;
/** Janela da multa: faltando esta quantidade de horas ou menos. */
export const MULTA_JANELA_HORAS = 24;
/** A janela conta pela data ORIGINAL (não pela data remarcada). */
export const MULTA_CONTA_DATA_ORIGINAL = true;
/** Comissão do app sobre o valor da consulta (líquido do médico = valor − comissão). */
export const COMISSAO_APP_PCT = 15;
/**
 * Taxa BION vigente até 22/12/2026. Só para histórico: pagamentos confirmados
 * antes da virada guardam este percentual em Pagamento.comissaoBionPct
 * (migração 20261222014500_pagamento_snapshot_comissao_bion).
 */
export const COMISSAO_APP_PCT_ANTES_DA_VIRADA = 10;

/** Snapshot da comissão gravado no Pagamento (colunas anuláveis). */
export type SnapshotComissaoBion = {
  comissaoBionPct?: number | null;
  comissaoBionCentavos?: number | null;
} | null | undefined;

/**
 * Percentual da comissão da BION de um pagamento: o snapshot gravado na
 * confirmação, quando existe; senão a taxa vigente (COMISSAO_APP_PCT).
 */
export function comissaoPctDoPagamento(snapshot?: SnapshotComissaoBion): number {
  const p = snapshot?.comissaoBionPct;
  if (typeof p === "number" && Number.isFinite(p) && p >= 0 && p <= 100) return p;
  return COMISSAO_APP_PCT;
}

/** Comissão da BION (centavos) sobre um valor, com o snapshot do pagamento. */
export function comissaoBionCentavosDoPagamento(valorCentavos: number, snapshot?: SnapshotComissaoBion): number {
  return pct(Math.max(0, valorCentavos), comissaoPctDoPagamento(snapshot));
}

/**
 * Dados do snapshot da comissão vigente, para gravar quando o pagamento é
 * confirmado (consultas, renovações pagas, retornos pagos e diferença da sala
 * de espera). Mesma conta da migração de histórico.
 */
export function snapshotComissaoVigente(valorReais: number): { comissaoBionPct: number; comissaoBionCentavos: number } {
  return {
    comissaoBionPct: COMISSAO_APP_PCT,
    comissaoBionCentavos: pct(reaisParaCentavos(valorReais), COMISSAO_APP_PCT),
  };
}

/** Campos do snapshot para os selects do Pagamento. */
export const SELECT_SNAPSHOT_COMISSAO = { comissaoBionPct: true, comissaoBionCentavos: true } as const;
/** Parte da multa que fica com o médico; o resto fica com o app. Sem comissão sobre a multa. */
export const MULTA_PARTE_MEDICO_PCT = 50;
/** Reembolso automático: nasce aprovado e segue para o gateway, sem o admin aprovar. */
export const REEMBOLSO_AUTOMATICO = true;
/**
 * Remarcação com multa: o paciente paga a multa pelo app e a nova data só vale
 * depois do pagamento aprovado. Enquanto isso o novo horário fica reservado
 * por este tempo; depois expira e o horário volta a ficar livre.
 */
export const RESERVA_REMARCACAO_MIN = 15;

/** A taxa do gateway sai do lado do médico (líquido = valor − comissão − taxa). */
export const TAXA_GATEWAY_NO_LIQUIDO = true;

/**
 * A "data original" recomeça depois de qualquer evento que NÃO é do paciente
 * (médico cancelou o dia, falha técnica do sistema, remarcação pelo admin)?
 * true: vale a data marcada na 1ª mudança do paciente depois do último evento
 * de médico/sistema/admin. false: vale a data marcada no 1º evento da consulta.
 */
export const MULTA_RECOMECA_APOS_EVENTO_NAO_PACIENTE = true;

/* ---------- Status ------------------------------------------------- */

/** Status que liberam o horário do médico (não contam como ocupados). */
export const STATUS_LIBERAM_HORARIO = ["cancelada", "concluida", "aguardando_reagendamento", "falta_paciente"];
/** Status que ficam fora do faturamento líquido. */
export const STATUS_FORA_DO_FATURAMENTO = ["cancelada", "aguardando_reagendamento"];
/** Status de reembolso que bloqueiam um novo pedido para o mesmo pagamento. */
export const REEMBOLSO_STATUS_ATIVOS = ["em_analise", "solicitado", "aprovado", "processado"];
/** Prazo (dias corridos depois da consulta) para pedir reembolso de uma falta (definido em dados.ts). */
export { REEMBOLSO_MANUAL_PRAZO_DIAS };
/** Tamanho aceito da justificativa do pedido manual. */
export const JUSTIFICATIVA_MIN = 10;
export const JUSTIFICATIVA_MAX = 1000;

export type PorEvento = "paciente" | "medico" | "sistema" | "admin";
export type TipoEvento = "cancelada" | "remarcada" | "falha_tecnica" | "falta_paciente";
/** reagendamento: paciente escolheu nova data para consulta em aguardando_reagendamento (sem multa; recomeça a contagem). */
export type MotivoEvento =
  | "pedido_paciente"
  | "agenda_cancelada"
  | "falha_tecnica"
  | "admin"
  | "reagendamento"
  | "falta_paciente"
  | "falta_medico";

/* ---------- Dinheiro ----------------------------------------------- */

/** `valor Float` (reais) antigo → centavos. */
export function reaisParaCentavos(reais: number): number {
  return Math.round((Number.isFinite(reais) ? reais : 0) * 100);
}

function pct(centavos: number, percentual: number): number {
  return Math.round((centavos * percentual) / 100);
}

/** Divide a multa entre médico e app (sem comissão sobre a multa). */
export function divisaoDaMulta(multaCentavos: number) {
  const medico = pct(multaCentavos, MULTA_PARTE_MEDICO_PCT);
  return { medicoCentavos: medico, appCentavos: multaCentavos - medico };
}

/**
 * Taxa do gateway válida em centavos: inteiro ≥ 0, limitada ao valor cobrado.
 * Origem prevista: Stripe `balance_transaction.fee` (já em centavos), gravada
 * em `Pagamento.stripeTaxaCentavos` (Int?, migração do Admin). null/ausente = 0.
 */
export function taxaGatewayValida(taxaCentavos: number | null | undefined, valorCentavos: number): number {
  if (typeof taxaCentavos !== "number" || !Number.isFinite(taxaCentavos) || taxaCentavos <= 0) return 0;
  return Math.min(Math.round(taxaCentavos), Math.max(0, valorCentavos));
}

/**
 * Líquido do médico numa consulta realizada (cobrança normal).
 * Regra (Alisson, 20/10, mantida em 21/11): a taxa REAL do gateway sai dos
 * 85% do médico. No modelo de 21/11 a cobrança nasce na conta da plataforma
 * e este líquido é o valor da TransferenciaMedico criada no desfecho
 * "realizada" (85% menos a taxa). A taxa NUNCA é devolvida ao médico em
 * reembolso (regra 6; o #137 saiu deste modelo).
 */
export function liquidoDaConsulta(
  valorCentavos: number,
  taxaGatewayCentavos: number | null = 0,
  snapshot?: SnapshotComissaoBion,
) {
  const comissao = pct(valorCentavos, comissaoPctDoPagamento(snapshot));
  const taxa = TAXA_GATEWAY_NO_LIQUIDO ? Math.min(taxaGatewayValida(taxaGatewayCentavos, valorCentavos), valorCentavos - comissao) : 0;
  return {
    brutoCentavos: valorCentavos,
    comissaoCentavos: comissao,
    taxaCentavos: taxa,
    liquidoCentavos: valorCentavos - comissao - taxa,
  };
}

/**
 * Item com reembolso: o paciente recebe de volta o valor reembolsado INTEIRO
 * (o Stripe não devolve a taxa do cartão). Do médico sai a parte dele (85%)
 * do reembolsado. A taxa do cartão sai SEMPRE do médico, inclusive no
 * reembolso integral (regra 6 de 21/11/2026): ele fica com 0 e a taxa fica
 * no saldo da plataforma, descontável de recebimento futuro do médico
 * daquela consulta (RepasseAjuste motivo 'taxa_reembolso'). O #137 (BION
 * devolvendo a taxa por transferência) foi REMOVIDO deste modelo.
 * Reembolso parcial → o médico paga a taxa inteira e perde 85% do
 * reembolsado, nunca abaixo de 0.
 */
export function liquidoComReembolso(
  valorCentavos: number,
  taxaGatewayCentavos: number | null,
  reembolsadoCentavos: number,
  snapshot?: SnapshotComissaoBion,
) {
  const l = liquidoDaConsulta(valorCentavos, taxaGatewayCentavos, snapshot);
  const antes = l.brutoCentavos - l.comissaoCentavos - l.taxaCentavos;
  const reembolsos = Math.min(antes, pct(Math.max(0, reembolsadoCentavos), 100 - comissaoPctDoPagamento(snapshot)));
  return { ...l, reembolsosCentavos: reembolsos, liquidoCentavos: antes - reembolsos };
}

/* ---------- Stripe Connect (modelo de 21/11/2026) ------------------ */
/*                                                                     */
/* Cobrança na conta da PLATAFORMA no ato da marcação (regra 1). Nada  */
/* é creditado ao médico no pagamento. A transferência (85% menos a    */
/* taxa real do cartão) nasce no desfecho "realizada" — ver            */
/* TransferenciaMedico e transferencia-medico.ts. Multa ≤ 24 h: a      */
/* metade do médico é transferida quando a multa é aplicada, e a taxa  */
/* sai dessa metade (regra 7). Reembolso: integral automático nas      */
/* regras 4 e 5; a taxa nunca volta ao médico (regra 6). Os modos      */
/* 'direta' e 'destino' (application_fee_amount, cobrança na conta do  */
/* médico) ficam no código só como LEGADO do modelo anterior.          */
/* ------------------------------------------------------------------ */

export type CobrancaConnect =
  | { tipo: "consulta" | "renovacao"; valorCentavos: number }
  | { tipo: "multa"; multaCentavos: number };

/**
 * Ponto ÚNICO do `application_fee_amount` (centavos) de uma cobrança com
 * destino na conta do médico: 15% da consulta/renovação (COMISSAO_APP_PCT)
 * ou a parte do app na multa (50%). Nada da taxa do gateway entra aqui.
 */
export function taxaPlataformaConnectCentavos(c: CobrancaConnect, snapshot?: SnapshotComissaoBion): number {
  if (c.tipo === "multa") return divisaoDaMulta(Math.max(0, c.multaCentavos)).appCentavos;
  return pct(Math.max(0, c.valorCentavos), comissaoPctDoPagamento(snapshot));
}

/**
 * Grava a taxa real do gateway (Stripe `balance_transaction.fee`) no
 * Pagamento, já validada (inteiro ≥ 0, limitada ao valor). A transferência
 * ao médico (TransferenciaMedico) desconta essa taxa dos 85% dele; no
 * reembolso a taxa NÃO é devolvida (regra 6 de 21/11; o #137 saiu).
 * null = o Stripe ainda não liquidou; não sobrescreve um valor já gravado.
 */
export async function registrarTaxaGateway(pagamentoId: string, taxaCentavos: number | null): Promise<number | null> {
  if (taxaCentavos === null) return null;
  const p = await db.pagamento.findUnique({ where: { id: pagamentoId }, select: { valor: true, stripeTaxaCentavos: true } });
  if (!p) return null;
  const taxa = taxaGatewayValida(taxaCentavos, Math.round(p.valor * 100));
  if (p.stripeTaxaCentavos !== taxa) await db.pagamento.update({ where: { id: pagamentoId }, data: { stripeTaxaCentavos: taxa } });
  // A taxa costuma chegar depois do desfecho (charge.updated). Se a
  // TransferenciaMedico ainda não foi enviada, recalcula o líquido com a taxa
  // real; uma transferência já enviada fica registrada para conciliação.
  const pendentes = await db.transferenciaMedico.findMany({
    where: { pagamentoId, status: "pendente" },
    select: { id: true, tipo: true, brutoCentavos: true, comissaoCentavos: true, multasCentavos: true },
  });
  for (const l of pendentes) {
    const base = l.brutoCentavos + l.multasCentavos;
    const taxaLinha =
      l.tipo === "consulta" ? Math.min(taxa, Math.max(0, l.brutoCentavos - l.comissaoCentavos)) : taxaGatewayValida(taxa, base);
    await db.transferenciaMedico.update({
      where: { id: l.id },
      data: {
        taxasCentavos: taxaLinha,
        liquidoCentavos: Math.max(0, l.brutoCentavos - l.comissaoCentavos - taxaLinha + l.multasCentavos),
      },
    });
  }
  return taxa;
}

/* ---------- Multa -------------------------------------------------- */

type EventoParaMulta = { por: string; em: Date; dataAnterior: Date; motivo?: string; tipo?: string; corrigidoEm?: Date | null };

/**
 * Data que vale para a janela da multa.
 * Com MULTA_RECOMECA_APOS_EVENTO_NAO_PACIENTE: a data que estava marcada na
 * 1ª mudança do paciente depois do último evento que não foi do paciente.
 * O reagendamento (paciente escolhe data depois de o médico/sistema cancelar)
 * também recomeça a contagem: a referência passa a ser a data escolhida nele.
 * Sem evento que se aplique: a data atual da consulta.
 */
export function dataOriginalParaMulta(eventos: EventoParaMulta[], dataAtual: Date): Date {
  if (!MULTA_CONTA_DATA_ORIGINAL) return dataAtual;
  // B14: evento corrigido/anulado pelo admin (corrigidoEm) não vale — mesma
  // regra das demais leituras (calcularMulta e EVENTO_VIGENTE). Sem o filtro,
  // um evento desfeito reiniciava a "data original" da janela de 24 h.
  const ordenados = eventos.filter((e) => !e.corrigidoEm).sort((a, b) => a.em.getTime() - b.em.getTime());
  if (!MULTA_RECOMECA_APOS_EVENTO_NAO_PACIENTE) return ordenados[0]?.dataAnterior ?? dataAtual;
  let inicio = 0;
  ordenados.forEach((e, i) => {
    if (e.por !== "paciente" || e.motivo === "reagendamento") inicio = i + 1;
  });
  const primeiroDoPaciente = ordenados.slice(inicio).find((e) => e.por === "paciente");
  return primeiroDoPaciente?.dataAnterior ?? dataAtual;
}

export type PreviaMulta = {
  /** Multa que será registrada (0 se isento ou fora da janela). */
  multaCentavos: number;
  /** Quanto volta ao paciente se ele cancelar (0 se não pagou). */
  reembolsoCentavos: number;
  valorCentavos: number;
  pago: boolean;
  /** Data que vale para a janela (ISO). */
  dataOriginal: string;
  /** Até quando dá para cancelar/remarcar sem multa (ISO e texto em Brasília). */
  semMultaAte: string;
  semMultaAteTexto: string;
  /** Motivo da isenção, se houver. */
  isencao: null | "nao_e_paciente" | "aguardando_reagendamento" | "fora_da_janela" | "falta_do_medico" | "arrependimento_legal";
};

/**
 * Prévia (e valor oficial) da multa para uma ação do paciente.
 * A janela de 24 h compara INSTANTES reais (o banco guarda UTC), então uma
 * consulta às 21h de Brasília não "pula" de dia; os textos saem em Brasília.
 */
export function calcularMulta(params: {
  consulta: { status: string; dataInicio: Date; valor: number; pago: boolean; createdAt?: Date | string | null };
  eventos: EventoParaMulta[];
  por: PorEvento;
  agora?: Date;
}): PreviaMulta {
  const { consulta, eventos, por } = params;
  const agora = params.agora ?? new Date();
  const valorCentavos = reaisParaCentavos(consulta.valor);
  const dataOriginal = dataOriginalParaMulta(eventos, consulta.dataInicio);
  const semMultaAte = new Date(dataOriginal.getTime() - MULTA_JANELA_HORAS * 3_600_000);

  let isencao: PreviaMulta["isencao"] = null;
  if (por !== "paciente") isencao = "nao_e_paciente";
  else if (consulta.status === "aguardando_reagendamento") isencao = "aguardando_reagendamento";
  else if (agora.getTime() < semMultaAte.getTime()) isencao = "fora_da_janela";
  // CDC art. 49: direito legal de arrependimento em até 7 dias corridos da contratação
  // e antes do início da consulta garante reembolso integral de 100% sem multa.
  else if (
    consulta.createdAt &&
    agora.getTime() - new Date(consulta.createdAt).getTime() <= 7 * 86_400_000 &&
    agora.getTime() < dataOriginal.getTime()
  ) {
    isencao = "arrependimento_legal";
  }
  // M-23 da auditoria: consulta que não ocorreu por FALTA DO MÉDICO (ou
  // falha técnica registrada) não gera multa ao paciente — mesmo depois do
  // horário. Antes, cancelamento após o início com falta do médico cobrava
  // 50% de uma consulta que não aconteceu por culpa do profissional.
  else if (
    eventos.some(
      (e) =>
        (e.tipo === "falta_medico" || e.tipo === "falha_tecnica") &&
        !e.corrigidoEm &&
        e.dataAnterior.getTime() === consulta.dataInicio.getTime(),
    )
  ) {
    isencao = "falta_do_medico";
  }

  // Só há o que cobrar se o paciente pagou: a multa sai do valor devolvido.
  const multaCentavos = isencao || !consulta.pago ? 0 : pct(valorCentavos, MULTA_PCT);
  return {
    multaCentavos,
    reembolsoCentavos: consulta.pago ? valorCentavos - multaCentavos : 0,
    valorCentavos,
    pago: consulta.pago,
    dataOriginal: dataOriginal.toISOString(),
    semMultaAte: semMultaAte.toISOString(),
    semMultaAteTexto: quandoClinica(semMultaAte),
    isencao,
  };
}

/* ---------- Gravação (sempre dentro da transação da Consulta) ------ */

export async function registrarEvento(
  tx: Prisma.TransactionClient,
  evento: {
    consultaId: string;
    tipo: TipoEvento;
    por: PorEvento;
    atorId?: string | null;
    dataAnterior: Date;
    dataNova?: Date | null;
    motivo: MotivoEvento;
    multaCentavos?: number | null;
  },
) {
  return tx.eventoConsulta.create({ data: { ...evento, atorId: evento.atorId ?? null, dataNova: evento.dataNova ?? null } });
}

/**
 * Cria o reembolso do pagamento confirmado da consulta, se houver.
 * Idempotente: se já existe um reembolso ATIVO para o pagamento, devolve o
 * existente (o índice único parcial na migração garante o mesmo no banco).
 * O envio ao gateway fica com o módulo de pagamentos (status → processado).
 */
export async function criarReembolsoSeDevido(
  tx: Prisma.TransactionClient,
  params: {
    consultaId: string;
    valorCentavos: number;
    multaCentavos: number;
    motivo: MotivoEvento | "multa_remarcacao_nao_aplicada" | "multa_remarcacao_medico_suspenso";
    solicitadoPor: string;
  },
) {
  if (params.valorCentavos <= 0) return null;
  const pagamento = await tx.pagamento.findUnique({ where: { consultaId: params.consultaId }, select: { id: true } });
  if (!pagamento) return null;
  return criarReembolsoPorPagamento(pagamento.id, params.motivo, tx, {
    valorCentavos: params.valorCentavos,
    multaCentavos: params.multaCentavos,
    solicitadoPor: params.solicitadoPor,
  });
}

/**
 * Cria o reembolso de um pagamento confirmado, com ou sem consulta
 * (renovação por mensagem). Só cria uma vez: se já há reembolso ATIVO para o
 * pagamento, devolve o existente. Sem `valores`, devolve o valor integral do
 * pagamento sem multa (recusa da renovação).
 */
export async function criarReembolsoPorPagamento(
  pagamentoId: string,
  motivo: MotivoEvento | "multa_remarcacao_nao_aplicada" | (string & {}),
  tx: Prisma.TransactionClient,
  valores?: { valorCentavos?: number; multaCentavos?: number; solicitadoPor?: string },
) {
  const pagamento = await tx.pagamento.findUnique({ where: { id: pagamentoId } });
  if (!pagamento || pagamento.status !== "confirmado") return null;
  const valorCentavos = valores?.valorCentavos ?? Math.round(pagamento.valor * 100);
  if (valorCentavos <= 0) return null;
  const ativo = await tx.reembolso.findFirst({
    where: { pagamentoId: pagamento.id, status: { in: REEMBOLSO_STATUS_ATIVOS } },
  });
  if (ativo) return ativo;
  if (pagamento.consultaId) await estornarComissaoCaptador(tx, pagamento.consultaId, `reembolso: ${motivo}`);
  return tx.reembolso.create({
    data: {
      pagamentoId: pagamento.id,
      valorCentavos,
      multaCentavos: valores?.multaCentavos ?? 0,
      motivo,
      status: REEMBOLSO_AUTOMATICO ? "aprovado" : "solicitado",
      solicitadoPor: valores?.solicitadoPor ?? "sistema",
    },
  });
}

/* ---------- Falha técnica / falta do médico (regra 4, 21/11) -------- */
// Regra do Alisson: falha técnica e falta do médico não têm multa e seguem o
// mesmo caminho. Consulta paga vai para "aguardando_reagendamento" com prazo
// de 7 dias corridos para remarcar sem custo (reembolsoAutomaticoEm); sem
// remarcação até o prazo, o reembolso INTEGRAL é automático e a compra é
// cancelada (vencerReembolsosAutomaticos). Sem pagamento confirmado, vai para
// "cancelada". O médico não recebe.

/* ---------- Desfecho da consulta (a consulta aconteceu?) ----------- */
// "Desfecho" é o que a sala/agenda do médico (feat/medico-falta-falha-sala),
// a verificação de presença e o admin gravam para dizer o que aconteceu:
//  - realizada: status "concluida" (o médico concluiu);
//  - falta_paciente: EventoConsulta tipo "falta_paciente" (status não muda);
//  - falha_tecnica / falta_medico: EventoConsulta tipo "falha_tecnica"
//    (motivo "falha_tecnica" | "falta_medico"); paga → aguardando_reagendamento,
//    não paga → cancelada.
// O evento só vale se NÃO foi corrigido pelo admin (corrigidoEm nulo) e se é
// da data ATUAL da consulta (dataAnterior = dataInicio): depois de uma falha
// técnica o paciente pode remarcar, e o evento antigo é da data antiga.
// "Sem desfecho": status ainda "ia acontecer" (STATUS_ABERTOS) e nenhum
// evento vigente da data atual. O fechamento do repasse deixa essas de fora
// (entram no fechamento seguinte ao desfecho) e a Fila do admin mostra as que
// estão assim há mais de 24 h.

/** Status em que a consulta ainda "ia acontecer" (mesma lista de STATUS_AVALIAVEIS da presença). */
export const STATUS_ABERTOS = ["confirmada", "em_espera", "pendente_anamnese"];
/** Tipos de EventoConsulta que são desfecho. */
export const TIPOS_EVENTO_DESFECHO = ["falta_paciente", "falha_tecnica"];
/** Filtro Prisma: evento ainda vale (não foi corrigido pelo admin). */
export const EVENTO_VIGENTE = { corrigidoEm: null } as const;
/** Sem desfecho há mais que isto: aparece na Fila do admin. */
export const SEM_DESFECHO_FILA_HORAS = 24;

export type Desfecho = "realizada" | "falta_paciente" | "falha_tecnica" | "falta_medico";
export type DesfechoAtual = Desfecho | "sem_desfecho" | "encerrada";

export const ROTULO_DESFECHO: Record<DesfechoAtual, string> = {
  realizada: "Realizada",
  falta_paciente: "Falta do paciente",
  falha_tecnica: "Falha técnica",
  falta_medico: "Falta do médico",
  sem_desfecho: "Sem desfecho",
  encerrada: "Cancelada/remarcada (sem desfecho de sala)",
};

export type EventoDesfechoMin = {
  id?: string;
  tipo: string;
  motivo: string;
  em?: Date;
  dataAnterior: Date;
  corrigidoEm?: Date | null;
};

/** Evento de desfecho que vale para a data atual (o mais recente), ou null. */
export function eventoDesfechoVigente<E extends EventoDesfechoMin>(dataInicio: Date, eventos: E[] | null | undefined): E | null {
  const validos = (eventos ?? []).filter(
    (e) => TIPOS_EVENTO_DESFECHO.includes(e.tipo) && !e.corrigidoEm && e.dataAnterior.getTime() === dataInicio.getTime(),
  );
  validos.sort((a, b) => (b.em?.getTime() ?? 0) - (a.em?.getTime() ?? 0));
  return validos[0] ?? null;
}

/** Desfecho da consulta (PURA): ver o bloco acima. */
export function desfechoDaConsulta(c: { status: string; dataInicio: Date; eventos?: EventoDesfechoMin[] | null }): DesfechoAtual {
  const ev = eventoDesfechoVigente(c.dataInicio, c.eventos);
  if (ev) return ev.tipo === "falta_paciente" ? "falta_paciente" : ev.motivo === "falta_medico" ? "falta_medico" : "falha_tecnica";
  if (c.status === "concluida") return "realizada";
  if (STATUS_ABERTOS.includes(c.status)) return "sem_desfecho";
  return "encerrada";
}

/**
 * O médico recebe por este desfecho (consulta paga)? Só "realizada"
 * (regra 2 de 21/11/2026). Falta do paciente NÃO paga mais o médico:
 * sem remarcação em 7 dias corridos, reembolso integral automático
 * (regra 5). Falta do médico/falha técnica: reembolso automático se não
 * houver remarcação (regra 4).
 */
export const medicoRecebe = (d: DesfechoAtual) => d === "realizada";

/** O motor do modelo novo só age quando a chave de servidor foi ligada. */
export const modeloPlataformaAtivo = () => process.env.BION_PAGAMENTO_RETIDO === "1";

/**
 * Bloco `financeiro` do desfecho (contrato 21/11, GET e POST
 * /api/medico/consultas/[id]/desfecho). Só leitura; sem nome de paciente, CPF
 * ou chave PIX. Estado: sem_pagamento → retido → transferido → reembolsado.
 */
export async function blocoFinanceiroDesfecho(consultaId: string) {
  const c = await db.consulta.findUnique({
    where: { id: consultaId },
    select: {
      status: true,
      pago: true,
      valor: true,
      eventos: {
        where: { tipo: { in: TIPOS_EVENTO_DESFECHO }, ...EVENTO_VIGENTE },
        select: { tipo: true, motivo: true, dataAnterior: true },
      },
      pagamento: {
        select: {
          status: true,
          stripeTaxaCentavos: true,
          ...SELECT_SNAPSHOT_COMISSAO,
          transferencias: {
            where: { tipo: "consulta" },
            select: { status: true, liquidoCentavos: true, descontoChargebackCentavos: true, enviadaEm: true },
            take: 1,
          },
          reembolsos: {
            select: { valorCentavos: true, status: true, processadoEm: true, criadoEm: true },
            orderBy: { criadoEm: "desc" as const },
            take: 1,
          },
        },
      },
    },
  });
  const bruto = reaisParaCentavos(c?.valor ?? 0);
  const { brutoCentavos, comissaoCentavos, taxaCentavos } = liquidoDaConsulta(bruto, c?.pagamento?.stripeTaxaCentavos ?? null, c?.pagamento);
  const antes = brutoCentavos - comissaoCentavos - taxaCentavos;
  const t = c?.pagamento?.transferencias?.[0] ?? null;
  const r = c?.pagamento?.reembolsos?.[0] ?? null;
  const semPagamento = !c?.pago || !c.pagamento || c.pagamento.status !== "confirmado";
  const estado = semPagamento
    ? "sem_pagamento"
    : r && ["aprovado", "processado"].includes(r.status)
      ? "reembolsado"
      : t?.status === "enviada" || t?.status === "descontada"
        ? "transferido" // 'descontada' = líquido todo consumido por taxas de chargeback (20261127c); nada mais a pagar
        : "retido";
  return {
    estado,
    valorCentavos: brutoCentavos,
    comissaoCentavos,
    taxaCentavos: c?.pagamento?.stripeTaxaCentavos ?? null,
    liquidoPrevistoCentavos: antes,
    transferencia: t
      ? { status: t.status, liquidoCentavos: t.liquidoCentavos, descontoChargebackCentavos: t.descontoChargebackCentavos, enviadaEm: t.enviadaEm?.toISOString() ?? null }
      : null,
    reembolso: r
      ? {
          valorCentavos: r.valorCentavos,
          taxaNaoDevolvidaCentavos: c?.pagamento?.stripeTaxaCentavos ?? 0,
          processadoEm: r.processadoEm?.toISOString() ?? null,
        }
      : null,
  };
}

/**
 * Falha técnica (ou falta do médico, com `motivo: "falta_medico"`): paga vai
 * para aguardando_reagendamento, não paga é cancelada. Idempotente: não faz
 * nada se a consulta já tiver falta_paciente ou falha_tecnica VIGENTE da data
 * atual (corrigidoEm nulo e dataAnterior = dataInicio), ou se já estiver
 * encerrada. Quem grava: `por` = "sistema" (padrão, atorId nulo), "medico"
 * (rota do desfecho: `{ motivo, por: "medico", atorId }`) ou "admin"
 * (correção de desfecho).
 */
export async function aplicarFalhaTecnica(
  tx: Prisma.TransactionClient,
  consultaId: string,
  opcoes: { motivo?: "falha_tecnica" | "falta_medico"; por?: "sistema" | "medico" | "admin"; atorId?: string | null } = {},
) {
  const motivo = opcoes.motivo ?? "falha_tecnica";
  const por = opcoes.por ?? "sistema";
  const atorId = por === "sistema" ? null : (opcoes.atorId ?? null);
  const consulta = await tx.consulta.findUnique({
    where: { id: consultaId },
    select: { id: true, status: true, pago: true, valor: true, dataInicio: true },
  });
  if (!consulta) return null;
  const jaTem = await tx.eventoConsulta.findFirst({
    where: {
      consultaId,
      tipo: { in: TIPOS_EVENTO_DESFECHO },
      ...EVENTO_VIGENTE,
      dataAnterior: consulta.dataInicio,
    },
    select: { id: true },
  });
  if (jaTem) return null;
  const novoStatus = statusAposFalhaDoMedico(consulta);
  const motivoTexto =
    motivo === "falta_medico" ? "O médico não compareceu à consulta" : "Falha técnica: a consulta não aconteceu";
  // Atômico: se outra requisição encerrou a consulta no meio, não faz nada.
  // Paga: prazo de 7 dias corridos para remarcar; venceu sem remarcação →
  // reembolso integral automático (regra 4).
  const { count } = await tx.consulta.updateMany({
    where: { id: consultaId, status: { notIn: ["cancelada", "concluida", "aguardando_reagendamento"] } },
    data:
      novoStatus === "cancelada"
        ? { status: novoStatus, motivoCancelamento: motivoTexto }
        : { status: novoStatus, reembolsoAutomaticoEm: prazoReembolsoAutomatico(new Date()) },
  });
  if (count === 0) return null;
  const evento = await registrarEvento(tx, {
    consultaId,
    tipo: "falha_tecnica",
    por,
    atorId,
    dataAnterior: consulta.dataInicio,
    motivo,
    multaCentavos: 0,
  });
  await cancelarReservasPendentes(tx, consultaId);
  return { status: novoStatus, evento };
}

/* ---------- Reembolso na falta do paciente (regra 5, 21/11) --------- */
// Regras do Alisson (21/11/2026): na falta do paciente o médico NÃO recebe.
// Sem remarcação em 7 dias corridos, o reembolso INTEGRAL é automático e a
// compra é cancelada, sem pedido nem justificativa (cron espera-medico,
// Consulta.reembolsoAutomaticoEm). Com esse prazo aberto, o pedido manual é
// barrado com 409 e texto próprio (decisão do Presidente de 27/11, contrato
// seção 3.1). Sem o campo preenchido, o pedido manual com justificativa
// continua existindo dentro do prazo (REEMBOLSO_MANUAL_PRAZO_DIAS), aprovado
// na hora, devolvido no cartão pelo Stripe: valor INTEGRAL. A taxa do cartão
// nunca é devolvida ao médico (regra 6; o #137 saiu deste modelo).

/** Até quando o paciente pode pedir reembolso de uma falta. */
export { prazoReembolsoManual };

type ReembolsoManualRow = {
  id: string;
  status: string;
  valorCentavos: number;
  justificativa: string | null;
  respostaAdmin: string | null;
  criadoEm: Date;
  decididoEm: Date | null;
};

export function reembolsoManualWire(r: ReembolsoManualRow) {
  return {
    id: r.id,
    status: r.status,
    valorCentavos: r.valorCentavos,
    justificativa: r.justificativa ?? "",
    respostaAdmin: r.respostaAdmin,
    criadoEm: r.criadoEm.toISOString(),
    decididoEm: r.decididoEm ? r.decididoEm.toISOString() : null,
  };
}

type Falha = {
  ok: false;
  erro: string;
  status: number;
  // Decisão do Presidente (27/11, contrato seção 3.1): o 409 do reembolso
  // automático leva motivo e o bloco automatico para o cliente explicar.
  motivo?: string;
  automatico?: { processadoEm: string | null; previstoPara: string | null };
};

/** Paciente pede reembolso de uma consulta marcada como falta. */
export async function pedirReembolsoManual(params: {
  consultaId: string;
  pacienteId: string;
  justificativa: string;
  agora?: Date;
}): Promise<{ ok: true; reembolso: ReembolsoManualRow } | Falha> {
  const agora = params.agora ?? new Date();
  const justificativa = params.justificativa.trim();
  if (justificativa.length < JUSTIFICATIVA_MIN || justificativa.length > JUSTIFICATIVA_MAX) {
    return {
      ok: false,
      erro: `Escreva uma justificativa entre ${JUSTIFICATIVA_MIN} e ${JUSTIFICATIVA_MAX} caracteres.`,
      status: 400,
    };
  }
  const consulta = await db.consulta.findUnique({
    where: { id: params.consultaId },
    include: {
      pagamento: true,
      eventos: { where: { tipo: { in: TIPOS_EVENTO_DESFECHO }, ...EVENTO_VIGENTE }, select: { tipo: true, motivo: true, em: true, dataAnterior: true } },
    },
  });
  if (!consulta) return { ok: false, erro: "Consulta não encontrada.", status: 404 };
  if (consulta.pacienteId !== params.pacienteId) return { ok: false, erro: "Acesso negado.", status: 403 };
  // Decisão do Presidente (27/11, contrato seção 3.1): com prazo de reembolso
  // automático aberto, o pedido manual é barrado com 409 e texto próprio.
  // A checagem vem ANTES da de desfecho: a falta do médico/falha técnica também
  // tem reembolso automático e não pode cair no "só para consultas marcadas
  // como falta". Sem o campo preenchido (chave desligada), nada muda.
  if (consulta.reembolsoAutomaticoEm) {
    const automatico = consulta.pagamento
      ? await db.reembolso.findFirst({
          where: { pagamentoId: consulta.pagamento.id, origem: "automatico", status: { in: REEMBOLSO_STATUS_ATIVOS } },
          select: { processadoEm: true },
        })
      : null;
    return {
      ok: false,
      erro: "O reembolso desta consulta é automático — você não precisa pedir. Ele é processado no mesmo cartão.",
      status: 409,
      motivo: "reembolso_automatico",
      automatico: {
        processadoEm: automatico?.processadoEm?.toISOString() ?? null,
        previstoPara: consulta.reembolsoAutomaticoEm.toISOString(),
      },
    };
  }
  // Só a falta VIGENTE da data atual (a corrigida pelo admin não vale).
  if (desfechoDaConsulta(consulta) !== "falta_paciente") {
    return { ok: false, erro: "O reembolso pelo app é só para consultas marcadas como falta.", status: 409 };
  }
  const pagamento = consulta.pagamento;
  if (!consulta.pago || !pagamento || pagamento.status !== "confirmado") {
    return { ok: false, erro: "Esta consulta não tem pagamento confirmado.", status: 409 };
  }
  if (agora.getTime() > prazoReembolsoManual(consulta.dataInicio).getTime()) {
    return {
      ok: false,
      erro: `O prazo de ${REEMBOLSO_MANUAL_PRAZO_DIAS} dias para pedir reembolso já terminou.`,
      status: 409,
    };
  }
  const existente = await db.reembolso.findFirst({
    where: {
      pagamentoId: pagamento.id,
      OR: [{ origem: "manual" }, { status: { in: REEMBOLSO_STATUS_ATIVOS } }],
    },
  });
  if (existente) {
    return { ok: false, erro: "Já existe um pedido de reembolso para esta consulta.", status: 409 };
  }
  const criado = await db
    .$transaction(async (tx) => {
      const r = await tx.reembolso.create({
        data: {
          pagamentoId: pagamento.id,
          valorCentavos: reaisParaCentavos(pagamento.valor),
          multaCentavos: 0,
          motivo: "falta_paciente",
          // Aprovado na hora (regra de 20/10): sem fila do admin.
          status: "aprovado",
          origem: "manual",
          justificativa,
          solicitadoPor: params.pacienteId,
          decididoPor: "sistema",
          decididoEm: agora,
        },
      });
      await estornarComissaoCaptador(tx, consulta.id, "reembolso: falta_paciente", agora);
      return r;
    }, OPCOES_TX_TRAVA)
    .catch((e: unknown) => {
      // Clique duplo: os índices únicos parciais barram o 2º pedido.
      if ((e as { code?: string }).code === "P2002") return null;
      throw e;
    });
  if (!criado) return { ok: false, erro: "Já existe um pedido de reembolso para esta consulta.", status: 409 };
  return { ok: true, reembolso: criado };
}

/** Admin aprova ou nega um pedido manual em análise. */
export async function decidirReembolsoManual(params: {
  reembolsoId: string;
  adminId: string;
  decisao: "aprovar" | "negar";
  resposta?: string;
}): Promise<{ ok: true; reembolso: ReembolsoManualRow & { pagamentoId: string | null } } | Falha> {
  const resposta = (params.resposta ?? "").trim().slice(0, JUSTIFICATIVA_MAX);
  if (params.decisao === "negar" && resposta.length < JUSTIFICATIVA_MIN) {
    return { ok: false, erro: "Para negar, explique o motivo ao paciente (mínimo de 10 caracteres).", status: 400 };
  }
  // updateMany com status no where: duas decisões ao mesmo tempo não passam.
  const { res, r } = await db.$transaction(async (tx) => {
    const res = await tx.reembolso.updateMany({
      where: { id: params.reembolsoId, origem: "manual", status: "em_analise" },
      data: {
        status: params.decisao === "aprovar" ? "aprovado" : "negado",
        respostaAdmin: resposta || null,
        decididoPor: params.adminId,
        decididoEm: new Date(),
      },
    });
    const r = await tx.reembolso.findUnique({
      where: { id: params.reembolsoId },
      include: { pagamento: { select: { consultaId: true } } },
    });
    if (res.count > 0 && params.decisao === "aprovar" && r?.pagamento?.consultaId) {
      await estornarComissaoCaptador(tx, r.pagamento.consultaId, `reembolso: ${r.motivo}`);
    }
    return { res, r };
  }, OPCOES_TX_TRAVA);
  if (!r || r.origem !== "manual") return { ok: false, erro: "Pedido de reembolso não encontrado.", status: 404 };
  if (res.count === 0) return { ok: false, erro: "Este pedido já foi decidido.", status: 409 };
  return { ok: true, reembolso: r };
}

/* ---------- Reembolso integral automático (regras 4 e 5, 21/11) ----- */
// Falta do médico sem remarcação (regra 4) e falta do paciente sem
// remarcação em 7 dias corridos (regra 5): reembolso INTEGRAL automático
// no mesmo cartão + cancelamento da compra, sem pedido nem justificativa.
// O prazo vive em Consulta.reembolsoAutomaticoEm, gravado quando o desfecho
// é registrado (presenca-consulta.ts / aplicarFalhaTecnica / correção do
// admin). Remarcação dentro do prazo limpa o campo. O cron espera-medico
// varre o campo vencido (vencerReembolsosAutomaticos). A taxa do cartão
// nunca é devolvida ao médico (regra 6).

export const PRAZO_REEMBOLSO_AUTOMATICO_DIAS = 7;

/**
 * Até quando a remarcação evita o reembolso automático: 7 dias corridos (PURA).
 * Regras 4 e 5 — decisão do Alisson de 27/11/2026 (confirmada, não suposição):
 * falta do médico sem remarcação e falta do paciente sem remarcação usam o
 * mesmo prazo de 7 dias corridos.
 */
export function prazoReembolsoAutomatico(em: Date): Date {
  return new Date(em.getTime() + PRAZO_REEMBOLSO_AUTOMATICO_DIAS * 86_400_000);
}

export const MOTIVO_CANCELAMENTO_REEMBOLSO_AUTOMATICO =
  "Prazo de 7 dias corridos sem remarcação terminou: reembolso integral automático";

/** Notificação do vencimento. Sem reembolso (valor 0): cancelada sem custo. (PURA) */
export function textoReembolsoAutomatico(especialidade: string, quando: string, comReembolso: boolean): { titulo: string; texto: string } {
  const base = `O prazo de 7 dias corridos para remarcar a consulta de ${especialidade} de ${quando} terminou.`;
  return comReembolso
    ? { titulo: "Reembolso automático", texto: `${base} O reembolso integral foi aprovado automaticamente, sem custo para você.` }
    : { titulo: "Consulta cancelada", texto: `${base} A consulta foi cancelada sem custo, e o seu direito ao retorno grátis volta.` };
}

/**
 * Job: reembolsa e cancela as consultas cujo prazo de remarcação venceu
 * (Consulta.reembolsoAutomaticoEm). Idempotente (updateMany com status no
 * where + um reembolso ativo por pagamento). Roda no cron espera-medico.
 */
export async function vencerReembolsosAutomaticos(agora: Date = new Date()): Promise<{ vencidas: number; reembolsadas: number }> {
  if (!modeloPlataformaAtivo()) return { vencidas: 0, reembolsadas: 0 };
  const consultas = await db.consulta.findMany({
    where: {
      reembolsoAutomaticoEm: { lte: agora },
      pago: true,
      OR: [
        { status: { in: ["falta_paciente", "aguardando_reagendamento"] } },
        // Regra 3.3: nova falta do médico depois da troca NA MESMA consulta
        // (espera renascida vencida; a consulta segue confirmada até o
        // paciente escolher). O marcador da espera renascida evita pegar uma
        // consulta confirmada comum.
        {
          status: "confirmada",
          esperaMedico: { status: "expirada", diferencaCentavos: REMARCACAO_PLATAFORMA_DIFERENCA_CENTAVOS, valorAntigoCentavos: { not: null } },
        },
      ],
    },
    select: {
      id: true,
      medicoId: true,
      pacienteId: true,
      especialidade: true,
      dataInicio: true,
      valor: true,
      status: true,
      eventos: {
        where: { tipo: { in: TIPOS_EVENTO_DESFECHO }, ...EVENTO_VIGENTE },
        select: { tipo: true, motivo: true, dataAnterior: true },
      },
    },
    orderBy: { reembolsoAutomaticoEm: "asc" },
    take: 50,
  });
  let vencidas = 0;
  let reembolsadas = 0;
  for (const c of consultas) {
    const ev = eventoDesfechoVigente(c.dataInicio, c.eventos);
    const motivo: MotivoEvento =
      c.status === "falta_paciente" ? "falta_paciente"
        : c.status === "confirmada" ? "falta_medico" // regra 3.3: espera renascida vencida, sem desfecho gravado
        : ev?.motivo === "falta_medico" ? "falta_medico" : "falha_tecnica";
    const r = await db.$transaction(async (tx) => {
      // Mesma trava do fechamento do repasse e da correção.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"repasse:" + c.medicoId}))`;
      const { count } = await tx.consulta.updateMany({
        where: { id: c.id, status: c.status, reembolsoAutomaticoEm: { lte: agora } },
        data: { status: "cancelada", motivoCancelamento: MOTIVO_CANCELAMENTO_REEMBOLSO_AUTOMATICO, reembolsoAutomaticoEm: null },
      });
      if (count === 0) return null;
      await registrarEvento(tx, {
        consultaId: c.id,
        tipo: "cancelada",
        por: "sistema",
        dataAnterior: c.dataInicio,
        motivo,
        multaCentavos: 0,
      });
      const reembolso = await criarReembolsoSeDevido(tx, {
        consultaId: c.id,
        valorCentavos: reaisParaCentavos(c.valor),
        multaCentavos: 0,
        motivo,
        solicitadoPor: "sistema",
      });
      await cancelarReservasPendentes(tx, c.id);
      // Regra 3.3: a espera renascida fica resolvida como cancelada — a
      // consulta foi cancelada pelo prazo e o paciente não escolhe mais.
      if (c.status === "confirmada") {
        await tx.esperaMedico.updateMany({
          where: { consultaId: c.id, status: { in: ["aguardando", "expirada"] } },
          data: { status: "cancelada", resolvidoEm: agora, reembolsoId: reembolso?.id ?? null },
        });
      }
      await tx.notificacao.create({
        data: {
          usuarioId: c.pacienteId,
          tipo: "agenda",
          ...textoReembolsoAutomatico(c.especialidade, quandoClinica(c.dataInicio, { day: "2-digit", month: "2-digit" }), !!reembolso),
        },
      });
      await tx.auditLog.create({
        data: {
          acao: "REEMBOLSO_AUTOMATICO_PRAZO",
          categoria: "pagamento",
          severidade: "warning",
          usuarioNome: "Sistema",
          role: "SISTEMA",
          entidade: "consulta",
          entidadeId: c.id,
          detalhes: JSON.stringify({ consultaId: c.id, reembolsoId: reembolso?.id ?? null, motivo }),
        },
      });
      return { reembolso };
    }, { timeout: 20_000, maxWait: 10_000 });
    if (r) vencidas++;
    if (r?.reembolso) reembolsadas++;
  }
  return { vencidas, reembolsadas };
}

/* ---------- Transferência ao médico (modelo 21/11) ------------------ */
// A cobrança nasce na plataforma; nada é creditado no pagamento. Estas
// funções criam a linha TransferenciaMedico (status "pendente"); o envio
// ao Stripe (source_transaction, obrigatório no BR) fica em
// transferencia-medico.ts. Uma linha por alvo: consultaId único na consulta
// realizada e no cancelamento com multa; remarcacaoId único na multa de
// remarcação. Repetição devolve a linha existente (idempotente).

/**
 * Antes de REMOVER transferências pendentes (correção de desfecho), devolve
 * aos chargebacks o desconto de taxas já consumido por elas — senão a dívida
 * sumiria junto com a linha (20261127c). Mesma transação do delete.
 */
async function estornarDescontosAntesDeRemover(tx: Prisma.TransactionClient, where: { consultaId: string; status: string; tipo?: string }) {
  const comDesconto = await tx.transferenciaMedico.findMany({
    where: { ...where, descontoChargebackCentavos: { gt: 0 } },
    select: { medicoId: true, descontoChargebackCentavos: true },
  });
  for (const t of comDesconto) await estornarDescontoChargeback(tx as unknown as TxDesconto, t.medicoId, t.descontoChargebackCentavos);
}

/**
 * Transferência da consulta REALIZADA (regra 2): 85% menos a taxa real do
 * cartão. Só com status "concluida" e pagamento confirmado.
 */
export async function criarTransferenciaConsultaSeDevido(tx: Prisma.TransactionClient, consultaId: string) {
  if (!modeloPlataformaAtivo()) return null;
  const c = await tx.consulta.findUnique({
    where: { id: consultaId },
    select: {
      id: true,
      status: true,
      pago: true,
      valor: true,
      medicoId: true,
      pagamento: { select: { id: true, status: true, stripeTaxaCentavos: true, ...SELECT_SNAPSHOT_COMISSAO } },
    },
  });
  if (!c || c.status !== "concluida" || !c.pago || !c.pagamento || c.pagamento.status !== "confirmado") return null;
  const existente = await tx.transferenciaMedico.findUnique({ where: { consultaId } });
  if (existente) return existente;
  const v = liquidoDaConsulta(reaisParaCentavos(c.valor), c.pagamento.stripeTaxaCentavos, c.pagamento);
  return tx.transferenciaMedico
    .create({
      data: {
        consultaId,
        medicoId: c.medicoId,
        pagamentoId: c.pagamento.id,
        tipo: "consulta",
        brutoCentavos: v.brutoCentavos,
        comissaoCentavos: v.comissaoCentavos,
        taxasCentavos: v.taxaCentavos,
        multasCentavos: 0,
        liquidoCentavos: v.liquidoCentavos,
      },
    })
    .catch((e: unknown) => {
      // Clique duplo / correção concorrente: o índice único barra a 2ª linha.
      if ((e as { code?: string }).code === "P2002") return tx.transferenciaMedico.findUnique({ where: { consultaId } });
      throw e;
    });
}

/**
 * Metade do médico na multa de CANCELAMENTO ≤ 24 h (regra 7): transferida
 * quando a multa é aplicada. A taxa do cartão (da cobrança original) sai
 * dessa metade. bruto = comissão = 0.
 */
export async function criarTransferenciaMultaCancelamento(tx: Prisma.TransactionClient, consultaId: string, multaCentavos: number) {
  if (!modeloPlataformaAtivo() || multaCentavos <= 0) return null;
  const c = await tx.consulta.findUnique({
    where: { id: consultaId },
    select: { medicoId: true, pagamento: { select: { id: true, stripeTaxaCentavos: true } } },
  });
  if (!c) return null;
  const existente = await tx.transferenciaMedico.findUnique({ where: { consultaId } });
  if (existente) return existente;
  const { medicoCentavos } = divisaoDaMulta(multaCentavos);
  const taxa = taxaGatewayValida(c.pagamento?.stripeTaxaCentavos, medicoCentavos);
  return tx.transferenciaMedico
    .create({
      data: {
        consultaId,
        medicoId: c.medicoId,
        pagamentoId: c.pagamento?.id ?? null,
        tipo: "multa_cancelamento",
        brutoCentavos: 0,
        comissaoCentavos: 0,
        taxasCentavos: taxa,
        multasCentavos: medicoCentavos,
        liquidoCentavos: medicoCentavos - taxa,
      },
    })
    .catch((e: unknown) => {
      if ((e as { code?: string }).code === "P2002") return tx.transferenciaMedico.findUnique({ where: { consultaId } });
      throw e;
    });
}

/**
 * Metade do médico na multa de REMARCAÇÃO ≤ 24 h (regra 7): transferida
 * quando a multa é aplicada (aprovarMultaRemarcacao). A taxa da cobrança da
 * multa (RemarcacaoPendente.stripeTaxaCentavos) sai dessa metade.
 */
export async function criarTransferenciaMultaRemarcacao(tx: Prisma.TransactionClient, remarcacaoId: string) {
  if (!modeloPlataformaAtivo()) return null;
  const r = await tx.remarcacaoPendente.findUnique({
    where: { id: remarcacaoId },
    select: {
      id: true,
      multaCentavos: true,
      status: true,
      stripeTaxaCentavos: true,
      consulta: { select: { medicoId: true } },
    },
  });
  if (!r || r.status !== "aprovada" || r.multaCentavos <= 0) return null;
  const existente = await tx.transferenciaMedico.findUnique({ where: { remarcacaoId } });
  if (existente) return existente;
  const { medicoCentavos } = divisaoDaMulta(r.multaCentavos);
  const taxa = taxaGatewayValida(r.stripeTaxaCentavos, medicoCentavos);
  return tx.transferenciaMedico
    .create({
      data: {
        remarcacaoId,
        medicoId: r.consulta.medicoId,
        pagamentoId: null,
        tipo: "multa_remarcacao",
        brutoCentavos: 0,
        comissaoCentavos: 0,
        taxasCentavos: taxa,
        multasCentavos: medicoCentavos,
        liquidoCentavos: medicoCentavos - taxa,
      },
    })
    .catch((e: unknown) => {
      if ((e as { code?: string }).code === "P2002") return tx.transferenciaMedico.findUnique({ where: { remarcacaoId } });
      throw e;
    });
}

/* ---------- Remarcação com multa (reserva + cobrança) -------------- */

type ReservaMin = { status: string; expiraEm: Date };

/** Reserva que ainda segura o horário (pendente e dentro do prazo). */
export function reservaVigente(r: ReservaMin, agora: Date = new Date()): boolean {
  return r.status === "pendente" && r.expiraEm.getTime() > agora.getTime();
}

/** Filtro Prisma das reservas vigentes. */
export function filtroReservaVigente(agora: Date = new Date()) {
  return { status: "pendente", expiraEm: { gt: agora } } as const;
}

/**
 * Há uma reserva vigente de OUTRA consulta do mesmo médico neste horário?
 * Usado na checagem de conflito ao agendar e ao remarcar.
 */
export async function horarioReservado(
  medicoId: string,
  dataInicio: Date,
  excetoConsultaId?: string,
  client: ClienteBanco = db,
) {
  // Uma reserva também ocupa 30 min: reserva às 09:15 bloqueia um agendamento
  // às 09:00–09:30, e vice-versa (mesma janela de sobreposição das consultas).
  const janela = janelaSobreposicao(dataInicio);
  const r = await client.remarcacaoPendente.findFirst({
    where: {
      ...filtroReservaVigente(),
      novaData: { gt: janela.gt, lt: janela.lt },
      consulta: { medicoId, ...(excetoConsultaId ? { id: { not: excetoConsultaId } } : {}) },
    },
    select: { id: true },
  });
  return !!r;
}

/**
 * Cancela, na transação da Consulta, a reserva pendente dela (cancelamento
 * por qualquer pessoa ou remarcação pelo admin). O polling do paciente vê
 * "cancelada" e o horário reservado é liberado na hora.
 */
export async function cancelarReservasPendentes(tx: Prisma.TransactionClient, consultaId: string) {
  return tx.remarcacaoPendente.updateMany({ where: { consultaId, status: "pendente" }, data: { status: "cancelada" } });
}

/** Início e fim (exclusivo) do dia civil em São Paulo que contém `d`.
 *  B-29: via API de fuso (partesNoFuso + instanteNoFuso), à prova de horário
 *  de verão — antes, offset fixo de −3 h como o resto do sistema não usa. */
export function diaSaoPaulo(d: Date): { inicio: Date; fim: Date } {
  const p = partesNoFuso(d);
  const inicio = instanteNoFuso(p.ano, p.mes, p.dia);
  return { inicio, fim: new Date(inicio.getTime() + 24 * 3600_000) };
}

/**
 * Médico cancelou a agenda do dia: reservas pendentes de OUTRAS consultas dele
 * cuja novaData cai nesse dia também caem (senão o pagamento aprovado depois
 * moveria a consulta para um dia que o médico cancelou).
 */
export async function cancelarReservasDoDia(tx: Prisma.TransactionClient, medicoId: string, dia: Date) {
  const { inicio, fim } = diaSaoPaulo(dia);
  return tx.remarcacaoPendente.updateMany({
    where: { status: "pendente", novaData: { gte: inicio, lt: fim }, consulta: { medicoId } },
    data: { status: "cancelada" },
  });
}

export function remarcacaoWire(r: {
  id: string;
  novaData: Date;
  multaCentavos: number;
  status: string;
  metodo: string;
  via: string | null;
  expiraEm: Date;
  criadoEm: Date;
  aprovadoEm: Date | null;
}) {
  const agora = new Date();
  // Expiração verificada na leitura: passou do prazo = expirada.
  const status = r.status === "pendente" && !reservaVigente(r, agora) ? "expirada" : r.status;
  return {
    id: r.id,
    novaData: r.novaData.toISOString(),
    novaDataTexto: quandoClinica(r.novaData),
    multaCentavos: r.multaCentavos,
    status,
    metodo: r.metodo,
    via: r.via,
    expiraEm: r.expiraEm.toISOString(),
    criadoEm: r.criadoEm.toISOString(),
    aprovadoEm: r.aprovadoEm?.toISOString() ?? null,
  };
}

/** Por que a multa paga não pode ser aplicada (a consulta não se move e a multa volta). */
export type ImpedimentoMulta = "medico_suspenso" | "reserva_invalida" | "horario_ocupado" | "dia_bloqueado" | "horario_vedado";

/**
 * Confere, DENTRO da transação travada, se a multa paga ainda pode mover a
 * consulta. A 1ª checagem é o médico: suspenso/anonimizado/inativo → a multa
 * não é cobrada e volta integral ao paciente (a BION devolve a taxa do cartão ao médico, #137), na
 * mesma regra de qualquer reembolso. Devolve null quando pode aplicar.
 */
export async function impedimentoMultaRemarcacao(
  tx: Prisma.TransactionClient,
  p: {
    consultaId: string;
    medicoId: string;
    statusConsulta: string;
    statusReserva: string;
    reservaVigente: boolean;
    novaData: Date;
  },
): Promise<ImpedimentoMulta | null> {
  if (await conferirMedicoAtivoNaTransacao(tx, p.medicoId)) return "medico_suspenso";
  const encerrada = STATUS_LIBERAM_HORARIO.includes(p.statusConsulta);
  if (!(p.statusReserva === "pendente" || p.statusReserva === "expirada") || !p.reservaVigente || encerrada) return "reserva_invalida";
  const ocupado = await tx.consulta.findFirst({
    where: { id: { not: p.consultaId }, medicoId: p.medicoId, dataInicio: p.novaData, status: { notIn: STATUS_LIBERAM_HORARIO } },
    select: { id: true },
  });
  if (ocupado) return "horario_ocupado";
  // Dia bloqueado pelo médico depois da reserva: não move; a multa volta.
  if (await diaBloqueado(tx, p.medicoId, p.novaData)) return "dia_bloqueado";
  // Horário novo em 23:00–00:00 (São Paulo): mesmo caminho — não move, a multa volta.
  if (consultaEmHorarioVedado(p.novaData)) return "horario_vedado";
  return null;
}

/**
 * Multa da remarcação APROVADA pelo gateway (webhook) ou pelo modo simulado.
 * Idempotente. Numa transação só:
 * - reserva vigente → consulta muda para novaData, EventoConsulta "remarcada"
 *   por paciente com a multa, reserva "aprovada";
 * - reserva já cancelada/expirada, consulta encerrada ou MÉDICO SUSPENSO →
 *   a consulta NÃO se move e a multa paga volta automaticamente como
 *   Reembolso integral (taxas com o app).
 * Também recusa (e devolve a multa) se o horário foi ocupado no meio tempo.
 */
export async function aprovarMultaRemarcacao(remarcacaoId: string, via: "webhook" | "simulado", gatewayRef?: string) {
  return db.$transaction(async (tx) => {
    // Trava o dia novo e o dia atual do médico ANTES de ler o estado: um
    // bloqueio do dia (ou outro agendamento) não intercala com a aplicação.
    const alvo = await tx.remarcacaoPendente.findUnique({
      where: { id: remarcacaoId },
      select: { novaData: true, consulta: { select: { medicoId: true, dataInicio: true } } },
    });
    if (!alvo) return null;
    await travarDias(tx, [
      { medicoId: alvo.consulta.medicoId, instante: alvo.novaData },
      { medicoId: alvo.consulta.medicoId, instante: alvo.consulta.dataInicio },
    ]);
    const r = await tx.remarcacaoPendente.findUnique({ where: { id: remarcacaoId }, include: { consulta: true } });
    if (!r) return null;
    if (r.status === "aprovada") return { remarcacao: r, aplicada: true, jaProcessada: true };
    const agora = new Date();
    const c = r.consulta;
    const impedimento = await impedimentoMultaRemarcacao(tx, {
      consultaId: c.id,
      medicoId: c.medicoId,
      statusConsulta: c.status,
      statusReserva: r.status,
      reservaVigente: reservaVigente({ ...r, status: "pendente" }, agora),
      novaData: r.novaData,
    });

    if (!impedimento) {
      // Remarcação aplicada: o prazo do reembolso automático perde o efeito.
      await tx.consulta.update({ where: { id: c.id }, data: { dataInicio: r.novaData, remarcada: true, reembolsoAutomaticoEm: null } });
      await registrarEvento(tx, {
        consultaId: c.id,
        tipo: "remarcada",
        por: "paciente",
        atorId: r.solicitadoPor,
        dataAnterior: c.dataInicio,
        dataNova: r.novaData,
        motivo: "pedido_paciente",
        multaCentavos: r.multaCentavos,
      });
      const atual = await tx.remarcacaoPendente.update({
        where: { id: r.id },
        data: { status: "aprovada", aprovadoEm: agora, via, gatewayRef: gatewayRef ?? r.gatewayRef },
      });
      // Regra 7: a metade do médico na multa é transferida na aplicação.
      await criarTransferenciaMultaRemarcacao(tx, r.id);
      return { remarcacao: atual, aplicada: true, jaProcessada: false };
    }

    // Pago, mas não dá mais para aplicar: devolve a multa.
    const atual = await tx.remarcacaoPendente.update({
      where: { id: r.id },
      data: {
        status: r.status === "pendente" ? "expirada" : r.status,
        via,
        gatewayRef: gatewayRef ?? r.gatewayRef,
      },
    });
    const existente = await tx.reembolso.findUnique({ where: { remarcacaoId: r.id } });
    if (!existente) {
      await tx.reembolso.create({
        data: {
          remarcacaoId: r.id,
          valorCentavos: r.multaCentavos,
          multaCentavos: 0,
          motivo: impedimento === "medico_suspenso" ? "multa_remarcacao_medico_suspenso" : "multa_remarcacao_nao_aplicada",
          // Médico suspenso: devolução integral e automática, sem depender do admin.
          status: REEMBOLSO_AUTOMATICO || impedimento === "medico_suspenso" ? "aprovado" : "solicitado",
          solicitadoPor: "sistema",
        },
      });
    }
    return { remarcacao: atual, aplicada: false, jaProcessada: false };
  }, OPCOES_TX_TRAVA);
}

/** Gateway reportou falha na multa: a consulta fica na data original. */
export async function falharMultaRemarcacao(remarcacaoId: string, via: "webhook" | "simulado") {
  const r = await db.remarcacaoPendente.findUnique({ where: { id: remarcacaoId } });
  if (!r || r.status !== "pendente") return r;
  return db.remarcacaoPendente.update({ where: { id: r.id }, data: { status: "falhou", via } });
}

/**
 * Grade do médico normalizada (grade-semana.ts é a regra única): a coluna
 * guarda o array legado (padrão de todos os dias) ou o objeto com dias
 * próprios. JSON inválido = grade vazia = sem restrição.
 */
export function gradeHorarios(perfil: { horariosDisponiveis?: string | null } | null): GradeSemana {
  if (!perfil) return { padrao: [], dias: {} };
  return normalizarGrade(perfil.horariosDisponiveis ?? null);
}

/**
 * A hora de início (HH:MM de São Paulo) faz parte da grade do médico
 * NAQUELE dia da semana? Grade totalmente vazia = sem restrição (médico
 * legado sem grade configurada), mesma regra que validarNovoHorario já
 * usava para a remarcação. Com grade por dia: vale a lista do dia da
 * consulta (própria ou padrão); dia com lista própria vazia = sem
 * horários naquele dia (recusa).
 */
export function horarioNaGrade(perfil: { horariosDisponiveis?: string | null } | null, dataInicio: Date): boolean {
  const grade = gradeHorarios(perfil);
  if (gradeTotalmenteVazia(grade)) return true;
  const p = partesNoFuso(dataInicio);
  // Dia da semana pelo calendário civil de São Paulo (0=Dom … 6=Sáb) —
  // mesma fórmula de conferirDiasEPausas (bloqueio-agenda.ts).
  const diaSemana = new Date(Date.UTC(p.ano, p.mes - 1, p.dia)).getUTCDay();
  const hhmm = `${String(p.hora).padStart(2, "0")}:${String(p.minuto).padStart(2, "0")}`;
  return horariosDoDia(grade, diaSemana).includes(hhmm);
}

/**
 * Janela de sobreposição de uma consulta que começa em `dataInicio`:
 * consultas duram DURACAO_CONSULTA_MIN (30 min) e não há dataFim no banco,
 * então dois atendimentos se sobrepõem quando o início de um cai dentro de
 * (outro início − 30 min, outro início + 30 min) — encostar (ex.: 09:00 e
 * 09:30) NÃO é sobreposição.
 */
export function janelaSobreposicao(dataInicio: Date): { gt: Date; lt: Date } {
  const ms = DURACAO_CONSULTA_MIN * 60_000;
  return { gt: new Date(dataInicio.getTime() - ms), lt: new Date(dataInicio.getTime() + ms) };
}

/**
 * Valida a nova data/hora de uma remarcação (mesma regra para o PATCH
 * "remarcar" e para a remarcação com multa): antecedência de 20 min, grade do
 * médico, dia bloqueado pelo médico, janela vedada 23:00–00:00 (São Paulo),
 * consulta que ocupa o horário e reserva vigente de outra consulta.
 */
export async function validarNovoHorario(
  consulta: { id: string; medicoId: string },
  data: string | undefined,
  hora: string | undefined,
): Promise<{ ok: true; dataInicio: Date } | { ok: false; erro: string; status: number }> {
  if (!data || !hora) return { ok: false, erro: "Informe a nova data e horário.", status: 400 };
  const dataInicio = parseDataHora(data, hora);
  if (dataInicio.getTime() < Date.now() + 20 * 60_000) {
    return { ok: false, erro: "Escolha um horário com pelo menos 20 minutos de antecedência.", status: 400 };
  }
  const perfilMedico = await db.perfilMedico.findUnique({ where: { userId: consulta.medicoId } });
  // Grade por dia da semana: a MESMA regra do agendamento (horarioNaGrade
  // lê a lista do dia da nova data; grade vazia = sem restrição).
  if (!horarioNaGrade(perfilMedico, dataInicio)) {
    return { ok: false, erro: "Esse horário não faz parte da agenda do médico.", status: 400 };
  }
  // M-25 da auditoria: remarcação segue a MESMA regra de dias de atendimento
  // e pausas semanais do agendamento (agora unificada em conferirDiasEPausas,
  // usada também por conferirHorarioNaTransacao — a checagem atômica).
  const erroGrade = conferirDiasEPausas(perfilMedico, dataInicio);
  if (erroGrade) {
    return { ok: false, erro: erroGrade, status: 409 };
  }
  // Dia inteiro bloqueado pelo médico (folga/férias) — antes da checagem de conflito.
  if (await diaBloqueado(db, consulta.medicoId, dataInicio)) {
    return { ok: false, erro: ERRO_DIA_BLOQUEADO, status: 409 };
  }
  // Sem teleconsulta entre 23:00 e 00:00 (São Paulo).
  if (consultaEmHorarioVedado(dataInicio)) {
    return { ok: false, erro: ERRO_HORARIO_VEDADO, status: 409 };
  }
  // Conflito por SOBREPOSIÇÃO de 30 min (não só início exato): uma consulta
  // às 09:15 sobre uma das 09:00–09:30 também ocupa o médico.
  const janela = janelaSobreposicao(dataInicio);
  const conflito = await db.consulta.findFirst({
    where: {
      id: { not: consulta.id },
      medicoId: consulta.medicoId,
      status: { notIn: STATUS_LIBERAM_HORARIO },
      dataInicio: { gt: janela.gt, lt: janela.lt },
    },
    select: { id: true },
  });
  if (conflito || (await horarioReservado(consulta.medicoId, dataInicio, consulta.id))) {
    return { ok: false, erro: ERRO_HORARIO_OCUPADO, status: 409 };
  }
  return { ok: true, dataInicio };
}

/* ------------------------------------------------------------------ */
/* Trava (médico, dia) nos caminhos que mudam a data de uma consulta    */
/* ------------------------------------------------------------------ */

export const ERRO_HORARIO_OCUPADO = "Esse horário já está ocupado na agenda do médico.";
export const ERRO_PACIENTE_OCUPADO = "O paciente já tem outra consulta nesse horário.";
export const ERRO_CONSULTA_MUDOU =
  "A consulta foi alterada por outra pessoa enquanto você salvava. Atualize a tela e tente de novo.";

/** Horário indisponível visto DENTRO da transação travada: desfaz tudo e vira resposta HTTP. */
export class HorarioIndisponivel extends Error {
  constructor(
    message: string,
    readonly status: number = 409,
  ) {
    super(message);
    this.name = "HorarioIndisponivel";
  }
}

/**
 * Toma a trava (médico, dia de São Paulo) de cada alvo — a mesma do
 * agendamento e do bloqueio do dia (bloqueio-agenda.ts) —, sem repetir e em
 * ordem fixa da chave. Quem pega mais de um dia sempre pega na mesma ordem e
 * as outras rotas pegam um dia só, então não há espera em ciclo (deadlock).
 * Chame no começo da transação, antes de ler o estado que será conferido.
 */
export async function travarDias(tx: Prisma.TransactionClient, alvos: { medicoId: string; instante: Date }[]) {
  const porChave = new Map<string, { medicoId: string; dia: string }>();
  for (const a of alvos) {
    const dia = diaIsoSaoPaulo(a.instante);
    porChave.set(chaveTravaDia(a.medicoId, dia), { medicoId: a.medicoId, dia });
  }
  for (const chave of [...porChave.keys()].sort()) {
    const { medicoId, dia } = porChave.get(chave)!;
    await travarDiaIso(tx, medicoId, dia);
  }
}

/**
 * Confere o horário DENTRO da transação, depois de `travarDias`: dia
 * bloqueado, janela vedada 23:00–00:00 (São Paulo), outra consulta do
 * médico, reserva vigente de outra consulta e,
 * com `pacienteId`, outra consulta do paciente. Devolve a mensagem de erro
 * (409) ou null quando o horário está livre.
 */
export async function conferirHorarioNaTransacao(
  tx: Prisma.TransactionClient,
  p: {
    consultaId: string;
    medicoId: string;
    dataInicio: Date;
    pacienteId?: string;
    /** Sessão por CPF: cadastro sem conta (captador) da mesma pessoa, conferido junto. */
    pacienteSemContaId?: string | null;
  },
): Promise<string | null> {
  const erroMedico = await conferirMedicoAtivoNaTransacao(tx, p.medicoId);
  if (erroMedico) return erroMedico;
  if (await diaBloqueado(tx, p.medicoId, p.dataInicio)) return ERRO_DIA_BLOQUEADO;
  if (consultaEmHorarioVedado(p.dataInicio)) return ERRO_HORARIO_VEDADO;
  // Dias de atendimento × pausas semanais do médico (grade): a remarcação e o
  // agendamento seguem a MESMA regra (P1-2/P1-3 da auditoria — antes a
  // remarcação ignorava a grade e o agendamento lia uma propriedade inexistente).
  const perfil = await tx.perfilMedico.findUnique({
    where: { userId: p.medicoId },
    select: { diasAtendimento: true, pausasSemanais: true, horariosDisponiveis: true },
  });
  const erroGrade = conferirDiasEPausas(perfil, p.dataInicio);
  if (erroGrade) return erroGrade;
  // Hora na grade do médico: o agendamento passa a exigir o mesmo que a
  // remarcação já exigia (grade vazia = sem restrição, médico legado).
  if (!horarioNaGrade(perfil, p.dataInicio)) return "Esse horário não faz parte da agenda do médico.";
  // Conflito por SOBREPOSIÇÃO de 30 min (não só início exato), para médico
  // e paciente — vale para criação, remarcação e remarcação com multa, que
  // todos passam por aqui dentro da transação travada.
  const janela = janelaSobreposicao(p.dataInicio);
  const choqueMedico = await tx.consulta.findFirst({
    where: { id: { not: p.consultaId }, medicoId: p.medicoId, dataInicio: { gt: janela.gt, lt: janela.lt }, status: { notIn: STATUS_LIBERAM_HORARIO } },
    select: { id: true },
  });
  if (choqueMedico || (await horarioReservado(p.medicoId, p.dataInicio, p.consultaId, tx))) return ERRO_HORARIO_OCUPADO;
  if (p.pacienteId) {
    const choquePaciente = await tx.consulta.findFirst({
      where: {
        id: { not: p.consultaId },
        ...(p.pacienteSemContaId
          ? { OR: [{ pacienteId: p.pacienteId }, { pacienteSemContaId: p.pacienteSemContaId }] }
          : { pacienteId: p.pacienteId }),
        dataInicio: { gt: janela.gt, lt: janela.lt },
        status: { notIn: STATUS_LIBERAM_HORARIO },
      },
      select: { id: true },
    });
    if (choquePaciente) return ERRO_PACIENTE_OCUPADO;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Correção de desfecho pelo ADMIN (regras do Alisson, 06/10/2026)      */
/*                                                                      */
/* Só o admin corrige o desfecho que o sistema ou o médico marcou, e    */
/* também dá desfecho a uma consulta que ficou sem (Fila > 24 h).       */
/*  - o evento antigo NÃO é apagado: fica marcado como corrigido         */
/*    (corrigidoEm, corrigidoPorId, motivoCorrecao) e deixa de valer;    */
/*  - o desfecho novo é gravado com por = "admin";                       */
/*  - modelo 21/11: o que o médico passa a receber vira TransferenciaMedico */
/*    no desfecho "realizada" (85% menos a taxa); o que ele deixa de receber */
/*    remove a transferência pendente (já enviada fica para conciliação);   */
/*    repasse fechado/pago é LEGADO e não reabre;                          */
/*  - reembolso pendente (em_analise/solicitado) é encerrado (status     */
/*    "negado" com a explicação — a trava do banco não tem "cancelado"); */
/*    reembolso aprovado/processado → recusa (o dinheiro já voltou);     */
/*  - notifica o paciente (e o médico quando muda o que ele recebe);     */
/*  - AuditLog com antes/depois; tudo numa transação, idempotente.       */
/* ------------------------------------------------------------------ */

export const DESFECHOS_ALVO: Desfecho[] = ["realizada", "falta_paciente", "falha_tecnica", "falta_medico"];
export const MOTIVO_CORRECAO_MIN = 10;
export const MOTIVO_CORRECAO_MAX = 1000;
const REEMBOLSO_PENDENTE = ["em_analise", "solicitado"];
const REEMBOLSO_JA_EFETIVO = ["aprovado", "processado"];

export type EstadoCorrecao = {
  consulta: {
    id: string;
    pacienteId: string;
    medicoId: string;
    especialidade: string;
    dataInicio: Date;
    status: string;
    pago: boolean;
    valor: number;
    motivoCancelamento: string | null;
  };
  /** Todos os eventos da consulta (para saber se algo aconteceu depois do desfecho). */
  eventos: { id: string; tipo: string; motivo: string; por: string; em: Date; dataAnterior: Date; corrigidoEm: Date | null }[];
  pagamento: { id: string; status: string; comissaoBionPct?: number | null; comissaoBionCentavos?: number | null } | null;
  reembolsos: { id: string; status: string; origem: string; valorCentavos: number }[];
  /** Repasse em que a consulta já entrou (item "consulta"), se houver. */
  repasse: { id: string; competencia: string; status: string } | null;
};

export type EfeitoDinheiro = "sem_pagamento" | "nenhum" | "entra_no_proximo_repasse" | "sai_do_repasse" | "desconto_se_reembolso";

export type PlanoCorrecao = {
  atual: DesfechoAtual;
  novo: Desfecho;
  statusAntes: string;
  statusDepois: string;
  eventoCorrigidoId: string | null;
  reembolsosEncerrados: { id: string; status: string; valorCentavos: number }[];
  dinheiro: {
    efeito: EfeitoDinheiro;
    pagoConfirmado: boolean;
    valorCentavos: number;
    /** Parte do médico (valor − 15%), o que entra ou sai do repasse. */
    liquidoMedicoCentavos: number;
    medicoRecebiaAntes: boolean;
    medicoRecebeDepois: boolean;
    repasse: { id: string; competencia: string; status: string } | null;
  };
  /** Frases da prévia (o que vai acontecer), em ordem. */
  efeitos: string[];
  /**
   * O paciente é avisado, menos quando a correção só tira o "sem desfecho" e
   * grava "realizada" (para ele nada muda na tela).
   */
  notificarPaciente: boolean;
  /**
   * O motivo do admin vai no texto ao paciente só quando a correção encerra
   * um pedido de reembolso pendente ou registra falta do paciente. Nos outros
   * casos, fica só no AuditLog.
   */
  motivoParaPaciente: boolean;
  /** O médico é avisado quando muda o que ele recebe (pagamento confirmado). */
  notificarMedico: boolean;
};

type FalhaCorrecao = { ok: false; erro: string; status: number };

const MUDA_O_QUE_O_MEDICO_RECEBE: EfeitoDinheiro[] = ["entra_no_proximo_repasse", "sai_do_repasse", "desconto_se_reembolso"];

const brlCentavos = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const diaBr = (iso: string) => iso.split("-").reverse().join("/");

/** Status depois da correção (a falha passa por aplicarFalhaTecnica, que decide pelo `pago`). */
function statusDepoisDe(novo: Desfecho, c: EstadoCorrecao["consulta"]): string {
  if (novo === "realizada") return "concluida";
  if (novo === "falta_paciente") return STATUS_ABERTOS.includes(c.status) ? c.status : "confirmada";
  return c.pago ? "aguardando_reagendamento" : "cancelada";
}

/**
 * Plano da correção (PURA, testada): o que muda, o efeito no dinheiro e as
 * recusas. A prévia da tela e a gravação usam o MESMO plano.
 */
export function planejarCorrecaoDesfecho(e: EstadoCorrecao, novo: Desfecho, agora: Date = new Date()): { ok: true; plano: PlanoCorrecao } | FalhaCorrecao {
  const c = e.consulta;
  if (!DESFECHOS_ALVO.includes(novo)) return { ok: false, erro: "Desfecho inválido.", status: 400 };
  if (c.dataInicio.getTime() > agora.getTime()) {
    return { ok: false, erro: "A consulta ainda não começou: não há desfecho para corrigir.", status: 409 };
  }
  const atual = desfechoDaConsulta({ status: c.status, dataInicio: c.dataInicio, eventos: e.eventos });
  if (atual === "encerrada") {
    return {
      ok: false,
      erro: "Esta consulta foi cancelada ou aguarda reagendamento por outro motivo (não por falta ou falha técnica): não há desfecho para corrigir.",
      status: 409,
    };
  }
  if (atual === novo) return { ok: false, erro: `A consulta já está como "${ROTULO_DESFECHO[novo]}".`, status: 409 };

  const evento = eventoDesfechoVigente(c.dataInicio, e.eventos);
  // Algo aconteceu DEPOIS do desfecho (o paciente cancelou pela escolha de
  // reembolso, o admin cancelou/remarcou): corrigir exigiria desfazer isso.
  if (evento?.em) {
    const depois = e.eventos.find(
      (x) => x.id !== evento.id && !TIPOS_EVENTO_DESFECHO.includes(x.tipo) && x.em.getTime() > evento.em.getTime(),
    );
    if (depois) {
      const quem = depois.por === "paciente" ? "pelo paciente" : depois.por === "admin" ? "pela administração" : depois.por === "medico" ? "pelo médico" : "pelo sistema";
      return {
        ok: false,
        erro: `Depois do desfecho, a consulta foi ${depois.tipo === "remarcada" ? "remarcada" : "cancelada"} ${quem}. Corrigir agora exigiria desfazer isso: não é feito pelo app.`,
        status: 409,
      };
    }
  }
  const efetivo = e.reembolsos.find((r) => REEMBOLSO_JA_EFETIVO.includes(r.status));
  if (efetivo) {
    return {
      ok: false,
      erro: `Esta consulta já tem reembolso ${efetivo.status === "processado" ? "processado" : "aprovado"} (${brlCentavos(efetivo.valorCentavos)}): o dinheiro já voltou ao paciente e a consulta já saiu do repasse. A correção não é feita pelo app.`,
      status: 409,
    };
  }
  const pendentes = e.reembolsos.filter((r) => REEMBOLSO_PENDENTE.includes(r.status));

  const pagoConfirmado = c.pago && e.pagamento?.status === "confirmado";
  const valorCentavos = reaisParaCentavos(c.valor);
  const liquido = liquidoDaConsulta(valorCentavos, 0, e.pagamento).liquidoCentavos;
  const antes = medicoRecebe(atual);
  const depois = medicoRecebe(novo);
  const rep = e.repasse;
  const repTexto = rep ? `o repasse de ${diaBr(rep.competencia)} (${rep.status === "pago" ? "já pago" : "fechado"})` : "";

  let efeito: EfeitoDinheiro;
  const efeitos: string[] = [];
  if (!pagoConfirmado) {
    efeito = "sem_pagamento";
    efeitos.push("Consulta sem pagamento confirmado: nada muda no dinheiro nem no repasse.");
  } else if (depois && rep) {
    efeito = "nenhum";
    efeitos.push(`A consulta já está n${repTexto}: o médico continua com ${brlCentavos(liquido)} e nada muda no repasse.`);
  } else if (depois) {
    efeito = antes ? "nenhum" : "entra_no_proximo_repasse";
    efeitos.push(
      antes
        ? `O médico continua recebendo ${brlCentavos(liquido)} na transferência após a consulta (85% menos a taxa do cartão).`
        : `O médico passa a receber ${brlCentavos(liquido)}: a transferência é criada no desfecho "realizada" (85% menos a taxa do cartão).`,
    );
  } else if (rep) {
    efeito = "desconto_se_reembolso";
    efeitos.push(
      `${repTexto.charAt(0).toUpperCase()}${repTexto.slice(1)} não reabre. Se o paciente escolher o reembolso integral, ${brlCentavos(liquido)} viram desconto no próximo repasse do médico; se remarcar, o médico não recebe de novo por esta consulta.`,
    );
  } else {
    efeito = antes ? "sai_do_repasse" : "nenhum";
    efeitos.push(antes ? `O médico deixa de receber ${brlCentavos(liquido)}: a transferência pendente é removida; uma transferência já enviada fica registrada para conciliação.` : "O médico não recebe por esta consulta.");
  }

  if (novo === "falha_tecnica" || novo === "falta_medico") {
    efeitos.push(
      c.pago
        ? `Status: aguardando reagendamento. O paciente pode remarcar sem custo em até 7 dias corridos; sem remarcação, o reembolso integral de ${brlCentavos(valorCentavos)} é automático e a consulta é cancelada.`
        : "Status: cancelada, sem custo para o paciente.",
    );
  } else if (novo === "falta_paciente") {
    if (pagoConfirmado) {
      efeitos.push(
        `O médico não recebe. Sem remarcação em 7 dias corridos (até ${quandoClinica(prazoReembolsoAutomatico(agora))}), o reembolso integral de ${brlCentavos(valorCentavos)} é automático e a consulta é cancelada. O paciente também pode pedir pelo app dentro do prazo.`,
      );
    }
  } else {
    efeitos.push("Status: concluída.");
  }
  for (const r of pendentes) {
    efeitos.push(`O pedido de reembolso ${r.status === "em_analise" ? "em análise" : "solicitado"} (${brlCentavos(r.valorCentavos)}) é encerrado: o paciente vê como negado, com a explicação.`);
  }
  if (evento) efeitos.push(`O registro "${ROTULO_DESFECHO[atual]}" fica no histórico, marcado como corrigido.`);
  const notificarPaciente = !(atual === "sem_desfecho" && novo === "realizada") || pendentes.length > 0;

  return {
    ok: true,
    plano: {
      atual,
      novo,
      statusAntes: c.status,
      statusDepois: statusDepoisDe(novo, c),
      eventoCorrigidoId: evento?.id ?? null,
      reembolsosEncerrados: pendentes.map((r) => ({ id: r.id, status: r.status, valorCentavos: r.valorCentavos })),
      dinheiro: {
        efeito,
        pagoConfirmado,
        valorCentavos,
        liquidoMedicoCentavos: liquido,
        medicoRecebiaAntes: antes,
        medicoRecebeDepois: depois,
        repasse: rep,
      },
      efeitos,
      notificarPaciente,
      motivoParaPaciente: notificarPaciente && (pendentes.length > 0 || novo === "falta_paciente"),
      notificarMedico: pagoConfirmado && MUDA_O_QUE_O_MEDICO_RECEBE.includes(efeito),
    },
  };
}

type ClienteLeitura = Prisma.TransactionClient | typeof db;

/** Lê tudo o que o plano precisa (null = consulta não existe). */
export async function carregarEstadoCorrecao(c: ClienteLeitura, consultaId: string): Promise<EstadoCorrecao | null> {
  const linha = await c.consulta.findUnique({
    where: { id: consultaId },
    select: {
      id: true,
      pacienteId: true,
      medicoId: true,
      especialidade: true,
      dataInicio: true,
      status: true,
      pago: true,
      valor: true,
      motivoCancelamento: true,
      eventos: {
        select: { id: true, tipo: true, motivo: true, por: true, em: true, dataAnterior: true, corrigidoEm: true },
        orderBy: { em: "asc" },
      },
      pagamento: {
        select: { id: true, status: true, ...SELECT_SNAPSHOT_COMISSAO, reembolsos: { select: { id: true, status: true, origem: true, valorCentavos: true } } },
      },
      repasseItens: {
        where: { tipo: "consulta" },
        select: { repasse: { select: { id: true, competencia: true, status: true } } },
        take: 1,
      },
    },
  });
  if (!linha) return null;
  const { eventos, pagamento, repasseItens, ...consulta } = linha;
  return {
    consulta,
    eventos,
    pagamento: pagamento ? { id: pagamento.id, status: pagamento.status } : null,
    reembolsos: pagamento?.reembolsos ?? [],
    repasse: repasseItens[0]?.repasse ?? null,
  };
}

/** Rótulos que o paciente lê (sem termo interno). */
export const ROTULO_DESFECHO_PACIENTE: Record<Desfecho, string> = {
  realizada: "realizada",
  falta_paciente: "falta",
  falha_tecnica: "falha técnica",
  falta_medico: "falta do médico",
};
/** Rótulos que o médico lê (a falta é do paciente). */
export const ROTULO_DESFECHO_MEDICO: Record<Desfecho, string> = {
  realizada: "realizada",
  falta_paciente: "falta do paciente",
  falha_tecnica: "falha técnica",
  falta_medico: "falta do médico",
};

/** "06/10 às 14:00", no fuso de São Paulo. */
const diaHora = (d: Date) => quandoClinica(d, { day: "2-digit", month: "2-digit" });

type NotificacaoCorrecao = { usuarioId: string; tipo: "agenda"; titulo: string; texto: string };

/**
 * Textos da notificação ao paciente e ao médico (mesmo formato do PATCH
 * /api/admin/reembolsos/[id]: { usuarioId, tipo: "agenda", titulo, texto }).
 * `null` = não notifica (ver plano.notificarPaciente / notificarMedico).
 * O motivo do admin só entra no texto do paciente quando plano.motivoParaPaciente.
 */
export function textosNotificacaoCorrecao(
  e: EstadoCorrecao,
  plano: PlanoCorrecao,
  motivo: string,
  agora: Date = new Date(),
): { paciente: NotificacaoCorrecao | null; medico: NotificacaoCorrecao | null } {
  const c = e.consulta;
  const consulta = `consulta de ${c.especialidade} de ${diaHora(c.dataInicio)}`;
  const atual = plano.atual === "sem_desfecho" || plano.atual === "encerrada" ? null : plano.atual;

  let paciente: NotificacaoCorrecao | null = null;
  if (plano.notificarPaciente) {
    const partes: string[] = [
      atual
        ? `O registro da ${consulta} foi corrigido. Antes estava como ${ROTULO_DESFECHO_PACIENTE[atual]}, agora está como ${ROTULO_DESFECHO_PACIENTE[plano.novo]}.`
        : `A ${consulta} foi registrada como ${ROTULO_DESFECHO_PACIENTE[plano.novo]}.`,
    ];
    if (plano.novo === "falha_tecnica" || plano.novo === "falta_medico") {
      partes.push(
        c.pago
          ? `Remarque no app até ${diaHora(prazoReembolsoAutomatico(agora))} sem custo. Sem remarcação até lá, o reembolso é integral e automático.`
          : "A consulta foi cancelada, sem custo para você.",
      );
    } else if (plano.novo === "falta_paciente" && plano.dinheiro.pagoConfirmado) {
      partes.push(
        `Sem remarcação em 7 dias corridos (até ${diaHora(prazoReembolsoAutomatico(agora))}), o reembolso integral é automático. Você também pode pedir pelo app dentro do prazo.`,
      );
    }
    if (plano.reembolsosEncerrados.length) partes.push("Seu pedido de reembolso desta consulta foi encerrado por causa desta correção.");
    if (plano.motivoParaPaciente) partes.push(`Motivo: ${motivo.trim()}`);
    paciente = { usuarioId: c.pacienteId, tipo: "agenda", titulo: "Registro da consulta corrigido", texto: partes.join(" ") };
  }

  let medico: NotificacaoCorrecao | null = null;
  if (plano.notificarMedico) {
    const d = plano.dinheiro;
    const valor = brlCentavos(d.liquidoMedicoCentavos);
    const inicio = atual
      ? `O registro da ${consulta} foi corrigido pela administração. Antes estava como ${ROTULO_DESFECHO_MEDICO[atual]}, agora está como ${ROTULO_DESFECHO_MEDICO[plano.novo]}.`
      : `A administração registrou a ${consulta} como ${ROTULO_DESFECHO_MEDICO[plano.novo]}.`;
    const efeito =
      d.efeito === "entra_no_proximo_repasse"
        ? `Os ${valor} desta consulta serão transferidos à sua conta Stripe (85% menos a taxa do cartão).`
        : d.efeito === "sai_do_repasse"
          ? `Os ${valor} desta consulta não serão mais transferidos: a transferência pendente é removida.`
          : `O repasse de ${diaBr(d.repasse?.competencia ?? "")} não muda. Se o paciente escolher o reembolso integral, ${valor} serão descontados do seu próximo repasse.`;
    medico = { usuarioId: c.medicoId, tipo: "agenda", titulo: "Desfecho corrigido pela administração", texto: `${inicio} ${efeito}` };
  }
  return { paciente, medico };
}

/** Prévia para a tela do admin: desfecho atual e o plano de cada desfecho possível. Só lê. */
export async function previaCorrecaoDesfecho(consultaId: string, agora: Date = new Date()) {
  const e = await carregarEstadoCorrecao(db, consultaId);
  if (!e) return null;
  const atual = desfechoDaConsulta({ status: e.consulta.status, dataInicio: e.consulta.dataInicio, eventos: e.eventos });
  return {
    atual,
    opcoes: DESFECHOS_ALVO.filter((d) => d !== atual).map((novo) => {
      const p = planejarCorrecaoDesfecho(e, novo, agora);
      return p.ok ? { novo, ok: true as const, plano: p.plano } : { novo, ok: false as const, erro: p.erro };
    }),
  };
}

/** Conflito dentro da transação: desfaz tudo e vira 409. */
class ConflitoCorrecao extends Error {}

/**
 * Grava a correção (só ADMIN; a rota confere o papel). Numa transação:
 * trava o médico (mesma trava do fechamento do repasse) e a consulta,
 * relê o estado, recalcula o plano e só então grava. Idempotente: pedir de
 * novo o desfecho que já vale devolve `jaAplicado` sem gravar nada.
 * `esperado` = desfecho que o admin viu na prévia; se mudou, 409.
 */
export async function corrigirDesfecho(params: {
  consultaId: string;
  novo: Desfecho;
  motivo: string;
  admin: { id: string; nome: string };
  esperado?: DesfechoAtual;
  agora?: Date;
}): Promise<{ ok: true; jaAplicado: boolean; plano: PlanoCorrecao | null; status: string } | FalhaCorrecao> {
  const agora = params.agora ?? new Date();
  const motivo = params.motivo.trim();
  if (motivo.length < MOTIVO_CORRECAO_MIN || motivo.length > MOTIVO_CORRECAO_MAX) {
    return { ok: false, erro: `Explique o motivo da correção (${MOTIVO_CORRECAO_MIN} a ${MOTIVO_CORRECAO_MAX} caracteres).`, status: 400 };
  }
  if (!DESFECHOS_ALVO.includes(params.novo)) return { ok: false, erro: "Desfecho inválido.", status: 400 };
  const dono = await db.consulta.findUnique({ where: { id: params.consultaId }, select: { medicoId: true } });
  if (!dono) return { ok: false, erro: "Consulta não encontrada.", status: 404 };

  try {
    return await db.$transaction(
      async (tx) => {
        // Mesma trava do fechamento (repasse.ts): a correção e o fechamento
        // do mesmo médico não se intercalam. Depois, a linha da consulta.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"repasse:" + dono.medicoId}))`;
        await tx.$queryRaw`SELECT id FROM "Consulta" WHERE id = ${params.consultaId} FOR UPDATE`;
        const e = await carregarEstadoCorrecao(tx, params.consultaId);
        if (!e) return { ok: false as const, erro: "Consulta não encontrada.", status: 404 };
        if (e.consulta.medicoId !== dono.medicoId) throw new ConflitoCorrecao();
        const atual = desfechoDaConsulta({ status: e.consulta.status, dataInicio: e.consulta.dataInicio, eventos: e.eventos });
        if (atual === params.novo) return { ok: true as const, jaAplicado: true, plano: null, status: e.consulta.status };
        if (params.esperado && params.esperado !== atual) {
          return {
            ok: false as const,
            erro: `O desfecho mudou para "${ROTULO_DESFECHO[atual]}" enquanto você revisava. Confira a prévia de novo.`,
            status: 409,
          };
        }
        const p = planejarCorrecaoDesfecho(e, params.novo, agora);
        if (!p.ok) return p;
        const plano = p.plano;
        const c = e.consulta;

        if (plano.eventoCorrigidoId) {
          const r = await tx.eventoConsulta.updateMany({
            where: { id: plano.eventoCorrigidoId, corrigidoEm: null },
            data: { corrigidoEm: agora, corrigidoPorId: params.admin.id, motivoCorrecao: motivo },
          });
          if (r.count !== 1) throw new ConflitoCorrecao();
        }
        for (const r of plano.reembolsosEncerrados) {
          const u = await tx.reembolso.updateMany({
            where: { id: r.id, status: { in: REEMBOLSO_PENDENTE } },
            data: {
              status: "negado",
              respostaAdmin: `Pedido encerrado: a administração corrigiu o registro da consulta para "${ROTULO_DESFECHO[plano.novo]}".`,
              decididoPor: params.admin.id,
              decididoEm: agora,
            },
          });
          if (u.count !== 1) throw new ConflitoCorrecao();
        }

        let statusFinal = plano.statusDepois;
        const deFalha = plano.atual === "falha_tecnica" || plano.atual === "falta_medico";
        if (plano.novo === "realizada" || plano.novo === "falta_paciente") {
          await tx.consulta.update({
            where: { id: c.id },
            data: {
              status: plano.statusDepois,
              // Falta do paciente paga: prazo de 7 dias corridos para
              // remarcar; venceu sem remarcação → reembolso automático.
              reembolsoAutomaticoEm: plano.novo === "falta_paciente" && c.pago ? prazoReembolsoAutomatico(agora) : null,
              ...(deFalha ? { motivoCancelamento: null } : {}),
            },
          });
          if (plano.novo === "falta_paciente") {
            await registrarEvento(tx, {
              consultaId: c.id,
              tipo: "falta_paciente",
              por: "admin",
              atorId: params.admin.id,
              dataAnterior: c.dataInicio,
              motivo: "falta_paciente",
              multaCentavos: 0,
            });
          }
          await cancelarReservasPendentes(tx, c.id);
        } else {
          // aplicarFalhaTecnica só age em consulta "aberta": abre de novo, na mesma transação.
          if (!STATUS_ABERTOS.includes(c.status)) {
            await tx.consulta.update({ where: { id: c.id }, data: { status: "confirmada", motivoCancelamento: null, reembolsoAutomaticoEm: null } });
          }
          const r = await aplicarFalhaTecnica(tx, c.id, {
            motivo: plano.novo === "falta_medico" ? "falta_medico" : "falha_tecnica",
            por: "admin",
            atorId: params.admin.id,
          });
          if (!r) throw new ConflitoCorrecao();
          statusFinal = r.status;
        }

        // Modelo 21/11: a transferência nasce no desfecho "realizada"; sair
        // dele remove a transferência ainda pendente (uma já enviada fica
        // registrada para conciliação). Entrando em "realizada", a multa de
        // cancelamento pendente deixa de valer. Desconto de chargeback já
        // consumido pela linha removida volta aos chargebacks (20261127c).
        if (plano.atual === "realizada" && plano.novo !== "realizada") {
          await estornarDescontosAntesDeRemover(tx, { consultaId: c.id, status: "pendente" });
          await tx.transferenciaMedico.deleteMany({ where: { consultaId: c.id, status: "pendente" } });
        }
        if (plano.novo === "realizada") {
          await estornarDescontosAntesDeRemover(tx, { consultaId: c.id, tipo: "multa_cancelamento", status: "pendente" });
          await tx.transferenciaMedico.deleteMany({ where: { consultaId: c.id, tipo: "multa_cancelamento", status: "pendente" } });
          await criarTransferenciaConsultaSeDevido(tx, c.id);
        }

        const notif = textosNotificacaoCorrecao(e, plano, motivo, agora);
        if (notif.paciente) await tx.notificacao.create({ data: notif.paciente });
        if (notif.medico) await tx.notificacao.create({ data: notif.medico });

        await tx.auditLog.create({
          data: {
            acao: "CONSULTA_DESFECHO_CORRIGIDO",
            categoria: "consulta",
            severidade: "warning",
            usuarioId: params.admin.id,
            usuarioNome: params.admin.nome,
            role: "ADMIN",
            entidade: "consulta",
            entidadeId: c.id,
            detalhes: JSON.stringify({
              motivo,
              antes: {
                desfecho: plano.atual,
                status: plano.statusAntes,
                eventoId: plano.eventoCorrigidoId,
                reembolsos: plano.reembolsosEncerrados.map((r) => ({ id: r.id, status: r.status })),
                repasseId: plano.dinheiro.repasse?.id ?? null,
              },
              depois: {
                desfecho: plano.novo,
                status: statusFinal,
                reembolsos: plano.reembolsosEncerrados.map((r) => ({ id: r.id, status: "negado" })),
                efeitoDinheiro: plano.dinheiro.efeito,
                liquidoMedicoCentavos: plano.dinheiro.liquidoMedicoCentavos,
              },
              notificados: [notif.paciente?.usuarioId, notif.medico?.usuarioId].filter(Boolean),
              motivoEnviadoAoPaciente: notif.paciente !== null && plano.motivoParaPaciente,
            }),
          },
        });
        return { ok: true as const, jaAplicado: false, plano: { ...plano, statusDepois: statusFinal }, status: statusFinal };
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
  } catch (e) {
    if (e instanceof ConflitoCorrecao) {
      return { ok: false, erro: "A consulta mudou enquanto a correção era gravada. Atualize e confira a prévia de novo.", status: 409 };
    }
    throw e;
  }
}
