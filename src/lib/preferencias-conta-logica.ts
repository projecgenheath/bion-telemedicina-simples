/**
 * Preferências da CONTA — regras puras (sem React, sem fetch, sem storage),
 * usadas pelo servidor (/api/conta/preferencias) e pelo cliente
 * (lib/preferencias-conta.ts). Testes: bun src/lib/preferencias-conta-logica.teste.ts
 *
 * Antes estas escolhas ficavam só no localStorage do aparelho; agora a
 * fonte é a tabela PreferenciaUsuario (migration 20261208d) e o aparelho
 * guarda só uma cópia (o tema precisa dela antes do login, no script
 * anti-piscada do app/layout.tsx).
 *
 * Só chaves fixas, com valor validado. Nada clínico nem pessoal entra aqui.
 */
import { validarGrade, type ParametrosGrade } from "@/components/bion/medico/metricas";

export type PapelConta = "PACIENTE" | "MEDICO" | "ADMIN" | "CLINICA" | "CAPTADOR";

export type PreferenciasConta = {
  tema?: "claro" | "escuro";
  /** Paciente e médico. */
  densidade?: "compacta" | "confortavel" | "grande";
  /** Admin (chave própria no aparelho: bion-admin-densidade). */
  densidadeAdmin?: "compacta" | "confortavel";
  /** Tour inicial do papel já visto. Só sobe `true`. */
  tourVisto?: true;
  /** Médico: parâmetros do formulário da grade da agenda (PR #285). */
  agendaGrade?: ParametrosGrade;
};

export type ChavePreferencia = keyof PreferenciasConta;

export const CHAVES_PREFERENCIA: ChavePreferencia[] = ["tema", "densidade", "densidadeAdmin", "tourVisto", "agendaGrade"];

/** Corpo máximo aceito pelo PUT (bytes de texto). */
export const LIMITE_CORPO_PREFERENCIAS = 8_000;

const PAPEIS_DA_CHAVE: Record<ChavePreferencia, PapelConta[]> = {
  tema: ["PACIENTE", "MEDICO", "ADMIN"],
  densidade: ["PACIENTE", "MEDICO"],
  densidadeAdmin: ["ADMIN"],
  tourVisto: ["PACIENTE", "MEDICO", "ADMIN"],
  agendaGrade: ["MEDICO"],
};

export function chavesDoPapel(papel: PapelConta): ChavePreferencia[] {
  return CHAVES_PREFERENCIA.filter((c) => PAPEIS_DA_CHAVE[c].includes(papel));
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizarGradeAgenda(v: unknown): ParametrosGrade | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.inicio !== "string" || typeof o.fim !== "string") return undefined;
  if (typeof o.duracao !== "number" || typeof o.intervalo !== "number") return undefined;
  const p: ParametrosGrade = { inicio: o.inicio, fim: o.fim, duracao: o.duracao, intervalo: o.intervalo };
  const pi = typeof o.pausaInicio === "string" ? o.pausaInicio : "";
  const pf = typeof o.pausaFim === "string" ? o.pausaFim : "";
  if (pi || pf) {
    if (!HHMM.test(pi) || !HHMM.test(pf)) return undefined;
    p.pausaInicio = pi;
    p.pausaFim = pf;
  }
  return validarGrade(p) ? undefined : p;
}

/** Valor válido da chave, ou undefined (descartado). */
export function normalizarValor<K extends ChavePreferencia>(chave: K, v: unknown): PreferenciasConta[K] | undefined {
  switch (chave) {
    case "tema":
      return (v === "claro" || v === "escuro" ? v : undefined) as PreferenciasConta[K];
    case "densidade":
      return (v === "compacta" || v === "confortavel" || v === "grande" ? v : undefined) as PreferenciasConta[K];
    case "densidadeAdmin":
      return (v === "compacta" || v === "confortavel" ? v : undefined) as PreferenciasConta[K];
    case "tourVisto":
      return (v === true ? true : undefined) as PreferenciasConta[K];
    case "agendaGrade":
      return normalizarGradeAgenda(v) as PreferenciasConta[K];
    default:
      return undefined;
  }
}

/**
 * Filtra um objeto qualquer para as chaves permitidas ao papel, com valor
 * válido. Chave desconhecida ou de outro papel é ignorada em silêncio.
 */
export function normalizarPreferencias(bruto: unknown, papel: PapelConta): PreferenciasConta {
  const saida: PreferenciasConta = {};
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return saida;
  const o = bruto as Record<string, unknown>;
  for (const chave of chavesDoPapel(papel)) {
    if (!(chave in o)) continue;
    const v = normalizarValor(chave, o[chave]);
    if (v !== undefined) (saida as Record<string, unknown>)[chave] = v;
  }
  return saida;
}

export type PlanoSincronizacao = {
  /** Sobe com "migrar": a nuvem NÃO é sobrescrita (o servidor mantém o que já tem). */
  migrar: PreferenciasConta;
  /** Sobe com "gravar": edições feitas aqui que não chegaram à nuvem (sem rede). */
  pendentes: PreferenciasConta;
  /** Vem da nuvem para a cópia do aparelho. */
  aplicarLocal: PreferenciasConta;
};

/**
 * Decide o que fazer na abertura do app, com a nuvem já lida:
 * - edição PENDENTE deste aparelho (feita sem rede) sobe e vence;
 * - antes da 1ª migração, o que existe só no aparelho sobe SEM sobrescrever
 *   chave que a nuvem já tem;
 * - o resto vem da nuvem para o aparelho.
 */
export function planejarSincronizacao(o: {
  nuvem: PreferenciasConta;
  local: PreferenciasConta;
  migrado: boolean;
  pendentes: ChavePreferencia[];
}): PlanoSincronizacao {
  const plano: PlanoSincronizacao = { migrar: {}, pendentes: {}, aplicarLocal: {} };
  const set = (alvo: PreferenciasConta, k: ChavePreferencia, v: unknown) => {
    (alvo as Record<string, unknown>)[k] = v;
  };
  const pend = new Set(o.pendentes);
  for (const k of CHAVES_PREFERENCIA) {
    const local = o.local[k];
    const nuvem = o.nuvem[k];
    if (pend.has(k) && local !== undefined) {
      if (JSON.stringify(local) !== JSON.stringify(nuvem)) set(plano.pendentes, k, local);
      continue;
    }
    if (nuvem !== undefined) {
      if (JSON.stringify(local) !== JSON.stringify(nuvem)) set(plano.aplicarLocal, k, nuvem);
      continue;
    }
    if (!o.migrado && local !== undefined) set(plano.migrar, k, local);
  }
  return plano;
}

export const temChaves = (p: PreferenciasConta) => Object.keys(p).length > 0;
