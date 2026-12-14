/**
 * Contador de visita da landing, no servidor.
 *
 * Regras fechadas com o Jurídico (parecer 10, 14/12):
 * - nenhum cookie, nenhum IP, nenhum user-agent, nada ligado a cadastro;
 * - `fbclid` só entra como hash com sal do dia, e só quando a visita aceitou a
 *   medição; recusa ou falta de segredo grava `null`;
 * - leitura é por campanha e por período, nunca por pessoa;
 * - retenção de 90 dias, apagada pelo cron `descarte-retencao`.
 */

import crypto from "node:crypto";

export const DIAS_RETENCAO_VISITA = 90;
/** Teto por IP no minuto: a rota é pública e grava linha, então não pode virar porta de spam. */
export const LIMITE_VISITAS_POR_MIN = 60;
export const PERIODOS_VISITA = [7, 30, 90] as const;
export type PeriodoVisita = (typeof PERIODOS_VISITA)[number];

const LIMITE_TEXTO = 120;
const LIMITE_CLICK_ID = 300;

/** Texto curto e sem espaços repetidos; vazio vira null. */
export function textoCurto(valor: unknown, limite = LIMITE_TEXTO): string | null {
  if (typeof valor !== "string") return null;
  const t = valor.trim().replace(/\s+/g, " ");
  if (!t) return null;
  return t.slice(0, limite);
}

/** Caminho da página, sem query nem hash, sempre começando em "/". */
export function paginaLimpa(valor: unknown): string {
  const t = textoCurto(valor, 300);
  if (!t) return "/";
  const semQuery = t.split(/[?#]/)[0];
  if (!semQuery.startsWith("/")) return "/";
  return semQuery.slice(0, LIMITE_TEXTO) || "/";
}

/** 7, 30 ou 90 dias; qualquer outra coisa cai no padrão de 30. */
export function periodoDeVisitas(valor: string | null | undefined): PeriodoVisita {
  const n = Number(valor);
  return (PERIODOS_VISITA as readonly number[]).includes(n) ? (n as PeriodoVisita) : 30;
}

/** Data de São Paulo (AAAA-MM-DD), que é o que define "o dia" do sal. */
export function diaEmSaoPaulo(agora: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

/** Sal do dia: muda a cada 24h e depende do segredo do servidor. */
export function salDoDia(agora: Date, segredo: string): string {
  return crypto.createHash("sha256").update(`${diaEmSaoPaulo(agora)}:${segredo}`).digest("hex");
}

/**
 * Hash do `fbclid` com o sal do dia.
 *
 * Devolve `null` quando não há `fbclid`, quando a visita recusou a medição ou
 * quando não existe segredo configurado. Nos dois últimos casos é melhor não
 * gravar nada do que guardar o identificador cru.
 */
export function hashFbclid(fbclid: unknown, sal: string | null): string | null {
  const t = textoCurto(fbclid, LIMITE_CLICK_ID);
  if (!t || !sal) return null;
  return crypto.createHash("sha256").update(`${sal}:${t}`).digest("hex");
}

export type LinhaVisita = {
  criadoEm: Date;
  origem: string | null;
  campanha: string | null;
};

export type GrupoCampanha = { campanha: string | null; origem: string | null; visitas: number };
export type GrupoOrigem = { origem: string | null; visitas: number };

/**
 * Conta visitas por campanha e por origem dentro da janela.
 *
 * Não agrupa por pessoa: o contador não tem identificador de visitante.
 * Campanha vazia aparece como `null` ("sem UTM"), não como string vazia.
 */
export function agruparVisitas(
  linhas: LinhaVisita[],
  desde: Date,
): { total: number; porCampanha: GrupoCampanha[]; porOrigem: GrupoOrigem[] } {
  const corte = desde.getTime();
  const dentro = linhas.filter((l) => l.criadoEm.getTime() >= corte);

  const campanhas = new Map<string, GrupoCampanha>();
  const origens = new Map<string, GrupoOrigem>();

  for (const l of dentro) {
    const chaveCampanha = `${l.campanha ?? ""}\u0000${l.origem ?? ""}`;
    const c = campanhas.get(chaveCampanha);
    if (c) c.visitas += 1;
    else campanhas.set(chaveCampanha, { campanha: l.campanha, origem: l.origem, visitas: 1 });

    const chaveOrigem = l.origem ?? "";
    const o = origens.get(chaveOrigem);
    if (o) o.visitas += 1;
    else origens.set(chaveOrigem, { origem: l.origem, visitas: 1 });
  }

  const ordenar = <T extends { visitas: number }>(a: T, b: T) => b.visitas - a.visitas;

  return {
    total: dentro.length,
    porCampanha: [...campanhas.values()].sort(ordenar),
    porOrigem: [...origens.values()].sort(ordenar),
  };
}

/** Início da janela do período, contado em dias de 24h. */
export function inicioDoPeriodo(periodo: PeriodoVisita, agora = new Date()): Date {
  return new Date(agora.getTime() - periodo * 86_400_000);
}
