/**
 * Captadores (PR 2) — constantes e regras puras do modelo de captadores.
 * Isomórfico, sem acesso a banco e sem criptografia: só regras de estado,
 * cálculo da comissão em centavos e validação de slug. As rotas, a página
 * exclusiva e o acesso por CPF vêm nos PRs seguintes.
 *
 * Decisões do Alisson (22/12/2026):
 * - Comissão do captador: 50% dos 15% brutos = 7,5% fixo (a BION absorve o Stripe).
 * - Vínculo de 12 meses: reservado no agendamento e ativado no 1º pagamento confirmado.
 */

/** Papel gravado em User.role. */
export const PAPEL_CAPTADOR = "CAPTADOR" as const;

// ---------------------------------------------------------------- PerfilCaptador
export type StatusPerfilCaptador = "pendente" | "aprovado" | "rejeitado" | "suspenso";
export const STATUS_PERFIL_CAPTADOR: readonly StatusPerfilCaptador[] = [
  "pendente",
  "aprovado",
  "rejeitado",
  "suspenso",
];
export const STATUS_PERFIL_CAPTADOR_PADRAO: StatusPerfilCaptador = "pendente";

/** Só captador aprovado usa a página exclusiva para agendar pacientes. */
export function captadorPodeAgendar(status: string): boolean {
  return status === "aprovado";
}

/** Mesmo formato do CHECK "PerfilCaptador_slug_check" na migration. */
export const SLUG_CAPTADOR_REGEX = /^[a-z0-9]([a-z0-9-]{1,48}[a-z0-9])$/;

export function slugCaptadorValido(slug: unknown): slug is string {
  return typeof slug === "string" && SLUG_CAPTADOR_REGEX.test(slug);
}

/** Gera um slug candidato a partir do nome (sem acento, minúsculo, hífens). */
export function slugCaptadorDoNome(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
}

// ---------------------------------------------------------------- Vínculo (carteira de 12 meses)
export type StatusVinculoCaptador = "reservado" | "ativo" | "expirado" | "cancelado";
export const STATUS_VINCULO_CAPTADOR: readonly StatusVinculoCaptador[] = [
  "reservado",
  "ativo",
  "expirado",
  "cancelado",
];
export const STATUS_VINCULO_CAPTADOR_PADRAO: StatusVinculoCaptador = "reservado";

/** Duração da carteira, contada a partir da ativação (1º pagamento confirmado). */
export const VINCULO_CAPTADOR_MESES = 12;

/**
 * Transições permitidas:
 *   reservado → ativo (1º pagamento confirmado) | cancelado
 *   ativo     → expirado (passou expiraEm) | cancelado
 *   expirado / cancelado → nada (estados finais)
 */
const TRANSICOES_VINCULO: Record<StatusVinculoCaptador, readonly StatusVinculoCaptador[]> = {
  reservado: ["ativo", "cancelado"],
  ativo: ["expirado", "cancelado"],
  expirado: [],
  cancelado: [],
};

export function ehStatusVinculoCaptador(v: unknown): v is StatusVinculoCaptador {
  return typeof v === "string" && (STATUS_VINCULO_CAPTADOR as readonly string[]).includes(v);
}

export function transicaoVinculoPermitida(de: StatusVinculoCaptador, para: StatusVinculoCaptador): boolean {
  return TRANSICOES_VINCULO[de].includes(para);
}

/**
 * expiraEm = ativadoEm + 12 meses (calendário UTC). Se o dia não existe no mês
 * de destino (ex.: 29/02), fica no último dia do mês, igual ao "+ interval '12 months'" do Postgres.
 */
export function calcularExpiracaoVinculo(ativadoEm: Date, meses: number = VINCULO_CAPTADOR_MESES): Date {
  const ano = ativadoEm.getUTCFullYear();
  const mes = ativadoEm.getUTCMonth() + meses;
  const dia = ativadoEm.getUTCDate();
  const ultimoDiaDestino = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      ano,
      mes,
      Math.min(dia, ultimoDiaDestino),
      ativadoEm.getUTCHours(),
      ativadoEm.getUTCMinutes(),
      ativadoEm.getUTCSeconds(),
      ativadoEm.getUTCMilliseconds(),
    ),
  );
}

/** Vínculo ativo e ainda dentro do prazo. */
export function vinculoVigente(
  v: { status: string; expiraEm: Date | null },
  agora: Date = new Date(),
): boolean {
  return v.status === "ativo" && v.expiraEm !== null && v.expiraEm.getTime() > agora.getTime();
}

// ---------------------------------------------------------------- Comissão
export type StatusComissaoCaptador = "prevista" | "confirmada" | "estornada" | "paga";
export const STATUS_COMISSAO_CAPTADOR: readonly StatusComissaoCaptador[] = [
  "prevista",
  "confirmada",
  "estornada",
  "paga",
];

/** 7,5% em pontos-base (1 bps = 0,01%). 50% dos 15% brutos da BION. */
export const COMISSAO_CAPTADOR_BPS = 750;

/** Comissão do captador em centavos: round(base × bps / 10000). */
export function comissaoCaptadorCentavos(
  baseCalculoCentavos: number,
  percentualBps: number = COMISSAO_CAPTADOR_BPS,
): number {
  if (!Number.isFinite(baseCalculoCentavos) || baseCalculoCentavos < 0) {
    throw new Error("Base de cálculo inválida para a comissão do captador.");
  }
  if (!Number.isFinite(percentualBps) || percentualBps < 0 || percentualBps > 10000) {
    throw new Error("Percentual inválido para a comissão do captador.");
  }
  return Math.round((Math.round(baseCalculoCentavos) * percentualBps) / 10000);
}

const TRANSICOES_COMISSAO: Record<StatusComissaoCaptador, readonly StatusComissaoCaptador[]> = {
  prevista: ["confirmada", "estornada"],
  confirmada: ["paga", "estornada"],
  paga: ["estornada"],
  estornada: [],
};

export function transicaoComissaoPermitida(de: StatusComissaoCaptador, para: StatusComissaoCaptador): boolean {
  return TRANSICOES_COMISSAO[de].includes(para);
}

// ---------------------------------------------------------------- Repasse manual
export type StatusRepasseCaptador = "aberto" | "pago" | "cancelado";
export const STATUS_REPASSE_CAPTADOR: readonly StatusRepasseCaptador[] = ["aberto", "pago", "cancelado"];

// ---------------------------------------------------------------- Sessão / tentativas por CPF
export type EscopoSessaoPacienteCpf = "consulta" | "portal";
export const ESCOPOS_SESSAO_PACIENTE_CPF: readonly EscopoSessaoPacienteCpf[] = ["consulta", "portal"];

export type RotaAcessoPacienteCpf = "link_consulta" | "portal_cpf";
export const ROTAS_ACESSO_PACIENTE_CPF: readonly RotaAcessoPacienteCpf[] = ["link_consulta", "portal_cpf"];

/** Trava de erros do acesso por CPF + data de nascimento. */
export const MAX_TENTATIVAS_ACESSO_PACIENTE = 5;
