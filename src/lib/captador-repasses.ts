/**
 * Captadores (PR 7) — contratos e validação do repasse manual e das comissões.
 * Isomórfico: usado pelas APIs, pelas telas do admin e do captador e pelos testes.
 */
import type { StatusComissaoCaptador, StatusRepasseCaptador } from "./captadores-modelo";

export type RepasseCaptadorDTO = {
  id: string;
  captadorId: string;
  captadorNome: string;
  captadorSlug: string;
  valorTotalCentavos: number;
  quantidadeConsultas: number;
  status: StatusRepasseCaptador;
  observacao: string | null;
  /** RepasseCaptador.comprovanteRef: identificador do PIX (texto), nunca arquivo ou link. */
  referenciaPagamento: string | null;
  tipoChavePix: string | null;
  chavePix: string | null;
  criadoEm: string;
  pagoEm: string | null;
  canceladoEm: string | null;
  pagoPorNome: string | null;
};

export type SaldoCaptadorDTO = {
  captadorId: string;
  captadorNome: string;
  captadorSlug: string;
  captadorStatus: string;
  tipoChavePix: string | null;
  chavePix: string | null;
  saldoCentavos: number;
  quantidadeConsultas: number;
  estornadoAposPagoCentavos: number;
};

/** Visão do próprio captador: sem CPF, sem médico, sem especialidade e sem dado clínico. */
export type ComissaoDoCaptadorDTO = {
  id: string;
  paciente: string;
  valorConsultaCentavos: number;
  valorCentavos: number;
  status: StatusComissaoCaptador;
  confirmadaEm: string | null;
  pagaEm: string | null;
  estornadaEm: string | null;
};

export type RepasseDoCaptadorDTO = {
  id: string;
  valorTotalCentavos: number;
  quantidadeConsultas: number;
  status: StatusRepasseCaptador;
  referenciaPagamento: string | null;
  criadoEm: string;
  pagoEm: string | null;
};

export type ComissoesCaptadorDTO = {
  resumo: {
    carteiraAtivos: number;
    carteiraReservados: number;
    aReceberCentavos: number;
    pagasCentavos: number;
    estornadasCentavos: number;
  };
  comissoes: ComissaoDoCaptadorDTO[];
  repasses: RepasseDoCaptadorDTO[];
};

/** Paciente que marcou direto pelo app: o captador recebe, mas não vê quem é. */
export const PACIENTE_DA_CARTEIRA = "Paciente da sua carteira";

export type AcaoRepasseValidada =
  | {
      acao: "marcar_pago";
      referenciaPagamento: string;
      observacao: string | null;
      valorEsperadoCentavos?: number;
    }
  | { acao: "cancelar"; observacao: string | null };

export type ResultadoAcaoRepasse = { ok: true; valor: AcaoRepasseValidada } | { ok: false; erro: string; campo?: string };

function texto(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim() : "";
}

/** Corpo do PATCH do repasse. Aceita também o nome da coluna, `comprovanteRef`. */
export function validarAcaoRepasse(b: Record<string, unknown>): ResultadoAcaoRepasse {
  const observacao = texto(b.observacao) || null;
  if (observacao && observacao.length > 500) {
    return { ok: false, erro: "A observação deve ter no máximo 500 caracteres.", campo: "observacao" };
  }
  if (b.acao === "cancelar") return { ok: true, valor: { acao: "cancelar", observacao } };
  if (b.acao !== "marcar_pago") return { ok: false, erro: "Ação inválida.", campo: "acao" };

  const referenciaPagamento = texto(b.referenciaPagamento ?? b.comprovanteRef);
  if (referenciaPagamento.length < 3 || referenciaPagamento.length > 200) {
    return { ok: false, erro: "Informe a referência do PIX (3 a 200 caracteres).", campo: "referenciaPagamento" };
  }
  if (/https?:\/\//i.test(referenciaPagamento)) {
    return { ok: false, erro: "Informe só o identificador do PIX, sem link.", campo: "referenciaPagamento" };
  }
  const esperado = b.valorEsperadoCentavos;
  if (esperado !== undefined && (typeof esperado !== "number" || !Number.isInteger(esperado) || esperado < 0)) {
    return { ok: false, erro: "Valor esperado inválido.", campo: "valorEsperadoCentavos" };
  }
  return { ok: true, valor: { acao: "marcar_pago", referenciaPagamento, observacao, valorEsperadoCentavos: esperado } };
}
