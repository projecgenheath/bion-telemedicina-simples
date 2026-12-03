/**
 * Exportação contábil (CSV) dos repasses no MODELO PLATAFORMA — formato
 * aprovado pelo Contabilidade e Jurídico em 02/12/2026 (base main
 * `4916bc6e`). Especificação:
 * C:\Users\Alisson\OpenBot\Shared\especificacao-csv-repasses-plataforma-2026-12-02.md
 *
 * Gerado NO CLIENTE com os dados que a RepassesSheet já carregou
 * (GET /api/medico/repasses). Nenhum valor é recalculado: cada linha usa os
 * centavos do próprio wire. As únicas derivações são de APRESENTAÇÃO:
 * a comissão em % (comissão ÷ bruto da mesma linha) e o líquido da
 * transferência já descontado do chargeback (valor efetivamente enviado).
 *
 * Diferenças em relação ao CSV do modelo antigo (`repasses-csv.ts`):
 * - uma linha por transferência, uma por reembolso e uma por consulta retida;
 * - 5 linhas de total (nunca somar o retido com o realizado);
 * - sem nome de paciente (só ids), sem ajustes e sem previsão no banco.
 *
 * O arquivo é extrato de controle, não nota fiscal. Sem CNPJ a BION não
 * emite documento fiscal; o médico leva ao contador dele.
 */

import type { DesfechoWire, ReembolsoWire, RetidoWire, TotaisWire, TransferenciaWire } from "@/lib/recebimento-modelo";
import { fmtCentavosCsv, fmtDataHoraCsv, pctComissaoCsv } from "./repasses-csv";

/** Subconjunto do wire que o arquivo precisa; campos ausentes viram bloco vazio. */
export type DadosCsvPlataforma = {
  retido?: RetidoWire | null;
  transferencias?: TransferenciaWire[] | null;
  reembolsos?: ReembolsoWire[] | null;
  totais?: TotaisWire | null;
};

export const CABECALHO_REPASSES_PLATAFORMA_CSV = [
  "Data",
  "Tipo",
  "Situação",
  "Desfecho",
  "Consulta (ID)",
  "Transferência (ID)",
  "Remarcação (ID)",
  "Enviado em",
  "Bruto (R$)",
  "Comissão (R$)",
  "Comissão (%)",
  "Taxa do gateway (R$)",
  "Reembolsado ao paciente (R$)",
  "Reembolsos a cargo do médico (R$)",
  "Multas (R$)",
  "Desconto de chargeback (R$)",
  "Líquido (R$)",
  "Observação",
];

/* ------------------------------------------------------------------ */
/* Escape e guarda de fórmula                                          */
/* ------------------------------------------------------------------ */

/**
 * Mesma guarda do CSV de auditoria do admin (`admin/auditoria/trilha.ts`):
 * célula de TEXTO que começa com = + - @ (ou tab/CR) ganha apóstrofo, para
 * o Excel/Sheets não executar fórmula. Número negativo real ("-130,00")
 * fica como está. Nunca se aplica a célula de número.
 */
const PARECE_NUMERO = /^-?\d+(?:[.,]\d+)?$/;
const riscoFormula = (s: string) => s !== "-" && (/^[=+@\t\r]/.test(s) || (s.startsWith("-") && !PARECE_NUMERO.test(s)));

const escapavel = (s: string) => s.includes(",") || s.includes('"') || s.includes("\n");
const aspas = (s: string) => (escapavel(s) ? `"${s.replace(/"/g, '""')}"` : s);

function celulaTexto(valor: string | null | undefined): string {
  let s = String(valor ?? "");
  if (riscoFormula(s)) s = `'${s}`;
  return aspas(s);
}



/* ------------------------------------------------------------------ */
/* Rótulos                                                             */
/* ------------------------------------------------------------------ */

const TIPO_TRANSFERENCIA: Record<string, string> = {
  consulta: "Consulta",
  multa_cancelamento: "Multa de cancelamento",
  multa_remarcacao: "Multa de remarcação",
};

const SITUACAO_TRANSFERENCIA: Record<string, string> = {
  pendente: "Pendente",
  enviada: "Enviado",
  falhou: "Falhou",
  descontada: "Descontada (sem valor a enviar)",
};

const DESFECHO: Record<DesfechoWire, string> = {
  realizada: "Realizada",
  falta_paciente: "Falta do paciente",
  falta_medico: "Falta do médico",
  falha_tecnica: "Falha técnica",
  sem_desfecho: "Sem desfecho",
  encerrada: "Cancelada ou remarcada",
};

const MOTIVO_REEMBOLSO: Record<string, string> = {
  falta_paciente: "Falta do paciente",
  falta_medico: "Falta do médico",
  falha_tecnica: "Falha técnica",
  reembolso_automatico: "Reembolso automático",
  reembolso: "Reembolso",
};

const rotuloDesfecho = (d: DesfechoWire | null | undefined) => (d ? DESFECHO[d] ?? d : "");
const rotuloMotivo = (m: string) => MOTIVO_REEMBOLSO[m] ?? m;

/* ------------------------------------------------------------------ */
/* Linha                                                               */
/* ------------------------------------------------------------------ */

type Celulas = {
  data?: string | null;
  tipo?: string;
  situacao?: string;
  desfecho?: string;
  consultaId?: string | null;
  transferenciaId?: string | null;
  remarcacaoId?: string | null;
  enviadoEm?: string | null;
  bruto?: number | null;
  comissao?: number | null;
  percentual?: string;
  taxa?: number | null;
  reembolsadoPaciente?: number | null;
  reembolsosCargo?: number | null;
  multas?: number | null;
  desconto?: number | null;
  liquido?: number | null;
  observacao?: string;
};

function linha(c: Celulas): string {
  return [
    fmtDataHoraCsv(c.data) === "" ? "" : celulaTexto(fmtDataHoraCsv(c.data)),
    celulaTexto(c.tipo),
    celulaTexto(c.situacao),
    celulaTexto(c.desfecho),
    celulaTexto(c.consultaId),
    celulaTexto(c.transferenciaId),
    celulaTexto(c.remarcacaoId),
    fmtDataHoraCsv(c.enviadoEm) === "" ? "" : celulaTexto(fmtDataHoraCsv(c.enviadoEm)),
    c.bruto === null || c.bruto === undefined ? "" : aspas(fmtCentavosCsv(c.bruto)),
    c.comissao === null || c.comissao === undefined ? "" : aspas(fmtCentavosCsv(c.comissao)),
    celulaTexto(c.percentual),
    c.taxa === null || c.taxa === undefined ? "" : aspas(fmtCentavosCsv(c.taxa)),
    c.reembolsadoPaciente === null || c.reembolsadoPaciente === undefined ? "" : aspas(fmtCentavosCsv(c.reembolsadoPaciente)),
    c.reembolsosCargo === null || c.reembolsosCargo === undefined ? "" : aspas(fmtCentavosCsv(c.reembolsosCargo)),
    c.multas === null || c.multas === undefined ? "" : aspas(fmtCentavosCsv(c.multas)),
    c.desconto === null || c.desconto === undefined ? "" : aspas(fmtCentavosCsv(c.desconto)),
    c.liquido === null || c.liquido === undefined ? "" : aspas(fmtCentavosCsv(c.liquido)),
    celulaTexto(c.observacao),
  ].join(",");
}

/* ------------------------------------------------------------------ */
/* Blocos                                                              */
/* ------------------------------------------------------------------ */

const OBS_TAXA_DESCONHECIDA = "taxa do cartão ainda não informada";
const OBS_REEMBOLSO_APROVADO = "reembolso aprovado, ainda não processado";
const OBS_REVERSAO_NAO_EFETIVADA = "reversão não efetivada; a conciliar";
const OBS_REEMBOLSO_SEM_TRANSFERENCIA = "consulta não transferida ao médico; sem valor a descontar";

function linhasRetido(retido: RetidoWire | null | undefined): string[] {
  if (!retido) return [];
  return retido.itens.map((i) =>
    linha({
      data: i.dataInicio,
      tipo: "Consulta",
      situacao: "Previsto",
      desfecho: rotuloDesfecho(i.desfecho),
      consultaId: i.consultaId,
      bruto: i.valorCentavos,
      comissao: i.comissaoCentavos,
      percentual: pctComissaoCsv(i.valorCentavos, i.comissaoCentavos),
      taxa: i.taxaCentavos,
      liquido: i.previstoCentavos,
      observacao: i.taxaCentavos === null ? OBS_TAXA_DESCONHECIDA : "",
    }),
  );
}

function linhasTransferencias(transferencias: TransferenciaWire[] | null | undefined): string[] {
  if (!transferencias) return [];
  return transferencias.map((t) => {
    const enviado = t.liquidoCentavos - t.descontoChargebackCentavos;
    return linha({
      data: t.criadaEm,
      tipo: TIPO_TRANSFERENCIA[t.tipo] ?? t.tipo,
      situacao: SITUACAO_TRANSFERENCIA[t.status] ?? t.status,
      // Multa não tem desfecho de consulta na planilha.
      desfecho: t.tipo === "consulta" ? rotuloDesfecho(t.desfecho) : "",
      consultaId: t.consultaId,
      transferenciaId: t.id,
      remarcacaoId: t.remarcacaoId,
      enviadoEm: t.enviadaEm,
      bruto: t.brutoCentavos,
      comissao: t.comissaoCentavos,
      percentual: pctComissaoCsv(t.brutoCentavos, t.comissaoCentavos),
      taxa: t.taxasCentavos,
      multas: t.multasCentavos,
      desconto: t.descontoChargebackCentavos,
      liquido: enviado,
    });
  });
}

function linhasReembolsos(reembolsos: ReembolsoWire[] | null | undefined): string[] {
  if (!reembolsos) return [];
  return reembolsos.map((r) => {
    const processado = Boolean(r.processadoEm);
    return linha({
      // A coluna é do processamento; quando aprovado e ainda não processado,
      // usa a criação (correção 3 do Jurídico) e a Situação avisa.
      data: r.processadoEm ?? r.criadoEm,
      tipo: "Reembolso",
      situacao: processado ? "Reembolsado" : "Reembolso aprovado (não processado)",
      desfecho: rotuloMotivo(r.motivo),
      consultaId: r.consultaId,
      reembolsadoPaciente: r.valorCentavos,
      reembolsosCargo: r.descontadoDoMedicoCentavos,
      // Regra de ouro da linha: 0 − 0 − 0 − cargo + 0 − 0 = −cargo.
      // `-0` não existe como valor contábil: zero fica "0,00".
      liquido: r.descontadoDoMedicoCentavos === 0 ? 0 : -r.descontadoDoMedicoCentavos,
      observacao: [
        !processado ? OBS_REEMBOLSO_APROVADO : null,
        !processado && r.previsaoDescontoCentavos > 0
          ? `reversão prevista de R$ ${fmtCentavosCsv(r.previsaoDescontoCentavos)} ainda não confirmada`
          : null,
        !processado && r.previsaoDescontoCentavos === 0 && !r.transferidaAoMedico
          ? OBS_REEMBOLSO_SEM_TRANSFERENCIA
          : null,
        processado && r.descontadoDoMedicoCentavos === 0 && r.transferidaAoMedico
          ? OBS_REVERSAO_NAO_EFETIVADA
          : null,
        processado && r.descontadoDoMedicoCentavos === 0 && !r.transferidaAoMedico
          ? OBS_REEMBOLSO_SEM_TRANSFERENCIA
          : null,
      ]
        .filter(Boolean)
        .join("; "),
    });
  });
}

/* ------------------------------------------------------------------ */
/* Totais (5 linhas)                                                   */
/* ------------------------------------------------------------------ */

function linhasTotais(dados: DadosCsvPlataforma): string[] {
  const transferencias = dados.transferencias ?? [];
  const reembolsos = dados.reembolsos ?? [];
  const totalRetido = dados.retido?.totalCentavos ?? 0;

  const somaTransf = (k: "brutoCentavos" | "comissaoCentavos" | "taxasCentavos" | "multasCentavos") =>
    transferencias.reduce((s, t) => s + t[k], 0);
  const liquidoTransf = transferencias.reduce((s, t) => s + t.liquidoCentavos - t.descontoChargebackCentavos, 0);
  const enviado = transferencias
    .filter((t) => t.status === "enviada" || t.status === "descontada")
    .reduce((s, t) => s + t.liquidoCentavos - t.descontoChargebackCentavos, 0);
  const reembolsosCargo = reembolsos.reduce((s, r) => s + r.descontadoDoMedicoCentavos, 0);
  const temProjecao = reembolsos.some((r) => !r.processadoEm && r.previsaoDescontoCentavos > 0);

  return [
    linha({
      tipo: "Total retido (previsto — não recebido)",
      liquido: totalRetido,
      observacao: "Inclui consultas sem desfecho, faltas e falhas, que não geram repasse.",
    }),
    linha({
      tipo: "Total das transferências (todos os status)",
      bruto: somaTransf("brutoCentavos"),
      comissao: somaTransf("comissaoCentavos"),
      percentual: pctComissaoCsv(somaTransf("brutoCentavos"), somaTransf("comissaoCentavos")),
      taxa: somaTransf("taxasCentavos"),
      multas: somaTransf("multasCentavos"),
      desconto: transferencias.reduce((s, t) => s + t.descontoChargebackCentavos, 0),
      liquido: liquidoTransf,
    }),
    linha({
      tipo: "Total efetivamente enviado (Enviado + Descontada)",
      liquido: enviado,
    }),
    linha({
      tipo: "Total de reembolsos a cargo do médico",
      reembolsosCargo,
      observacao: temProjecao
        ? "Reembolso aprovado e ainda não processado não entra neste total; a previsão está na observação da linha."
        : "",
    }),
    linha({
      tipo: "Total líquido recebido",
      liquido: enviado - reembolsosCargo,
    }),
  ];
}

/* ------------------------------------------------------------------ */
/* Montagem                                                            */
/* ------------------------------------------------------------------ */

/** Conteúdo completo (com BOM). Blocos: retido, transferências, reembolsos, totais. */
export function csvRepassesPlataforma(dados: DadosCsvPlataforma): string {
  const corpo = [
    ...linhasRetido(dados.retido),
    ...linhasTransferencias(dados.transferencias),
    ...linhasReembolsos(dados.reembolsos),
    ...linhasTotais(dados),
  ];
  return "\uFEFF" + [CABECALHO_REPASSES_PLATAFORMA_CSV.join(","), ...corpo].join("\n");
}

/** Dia da exportação no fuso da clínica, "AAAA-MM-DD". */
export function diaExportacaoSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

/** `bion-repasses-plataforma-AAAA-MM-DD.csv` (dia da exportação). */
export function nomeCsvRepassesPlataforma(agora: Date = new Date()): string {
  return `bion-repasses-plataforma-${diaExportacaoSaoPaulo(agora)}.csv`;
}