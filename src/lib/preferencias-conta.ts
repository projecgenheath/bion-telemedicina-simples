"use client";

/**
 * Preferências da CONTA no cliente: a nuvem (/api/conta/preferencias) é a
 * fonte; o localStorage fica como CÓPIA deste aparelho (o tema precisa dela
 * antes do login, no script anti-piscada do app/layout.tsx).
 *
 * - `sincronizarPreferenciasConta`: roda ao abrir o app logado. Na 1ª vez
 *   sobe o que só existia no aparelho sem sobrescrever a nuvem e marca
 *   `bion-pref-migrado:<id>` só depois do OK do servidor. Sem rede: nada é
 *   apagado nem marcado; tenta de novo na próxima abertura.
 * - `salvarPreferenciaConta`: grava a cópia local na hora e sobe. Antes do
 *   envio marca a chave como pendente; só desmarca com o OK do servidor —
 *   assim uma edição feita sem rede sobe na próxima abertura em vez de ser
 *   trocada pelo valor antigo da nuvem.
 */
import {
  CHAVES_PREFERENCIA,
  chavesDoPapel,
  normalizarPreferencias,
  normalizarValor,
  planejarSincronizacao,
  temChaves,
  type ChavePreferencia,
  type PapelConta,
  type PreferenciasConta,
} from "@/lib/preferencias-conta-logica";

/** Disparado quando a cópia local muda por causa da nuvem (detail: chaves). */
export const EVENTO_PREFERENCIAS_CONTA = "bion-preferencias-conta";
/** Evento que o painel do admin já ouve (ui/preferencias.ts). */
const EVENTO_ADMIN = "bion-admin-preferencia";

type Conta = { id: string; papel: PapelConta };
let contaAtual: Conta | null = null;

export const chaveMigrado = (id: string) => `bion-pref-migrado:${id}`;
export const chavePendentes = (id: string) => `bion-pref-pendente:${id}`;
export const chaveTourLocal = (papel: PapelConta) => `bion-tour-${papel.toLowerCase()}`;
export const chaveGradeLocal = (medicoId: string) => `bion-medico-grade:${medicoId}`;

function ler(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function gravar(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* modo privado / sem espaço: só não guarda a cópia */
  }
}
function apagar(k: string) {
  try {
    localStorage.removeItem(k);
  } catch {
    /* nada a fazer */
  }
}

/** Chave do localStorage de cada preferência (a mesma que o app já usava). */
function chaveLocal(chave: ChavePreferencia, conta: Conta): string {
  switch (chave) {
    case "tema":
      return "bion-tema";
    case "densidade":
      return "bion-densidade";
    case "densidadeAdmin":
      return "bion-admin-densidade";
    case "tourVisto":
      return chaveTourLocal(conta.papel);
    case "agendaGrade":
      return chaveGradeLocal(conta.id);
  }
}

function lerLocal(chave: ChavePreferencia, conta: Conta): unknown {
  const bruto = ler(chaveLocal(chave, conta));
  if (bruto === null) return undefined;
  if (chave === "tourVisto") return bruto ? true : undefined;
  if (chave === "agendaGrade") {
    try {
      return normalizarValor(chave, JSON.parse(bruto));
    } catch {
      return undefined;
    }
  }
  return normalizarValor(chave, bruto);
}

function gravarLocal(chave: ChavePreferencia, valor: unknown, conta: Conta) {
  const k = chaveLocal(chave, conta);
  if (chave === "tourVisto") gravar(k, "visto");
  else if (chave === "agendaGrade") gravar(k, JSON.stringify(valor));
  else gravar(k, String(valor));
}

/** Efeito visual imediato da cópia local (classes do <html>). */
function aplicarNaTela(chave: ChavePreferencia, valor: unknown) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (chave === "tema") root.classList.toggle("dark", valor === "escuro");
  if (chave === "densidade") {
    root.classList.remove("densidade-compacta", "densidade-confortavel", "densidade-grande");
    root.classList.add(`densidade-${String(valor)}`);
  }
}

function lerPendentes(id: string): ChavePreferencia[] {
  try {
    const v = JSON.parse(ler(chavePendentes(id)) ?? "[]");
    return Array.isArray(v) ? v.filter((k): k is ChavePreferencia => CHAVES_PREFERENCIA.includes(k)) : [];
  } catch {
    return [];
  }
}
function gravarPendentes(id: string, lista: ChavePreferencia[]) {
  const unica = [...new Set(lista)];
  if (unica.length) gravar(chavePendentes(id), JSON.stringify(unica));
  else apagar(chavePendentes(id));
}

async function lerNuvem(papel: PapelConta): Promise<PreferenciasConta | null> {
  const res = await fetch("/api/conta/preferencias", { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return null;
  const j = (await res.json().catch(() => null)) as { dados?: unknown } | null;
  return j ? normalizarPreferencias(j.dados, papel) : null;
}

async function enviar(dados: PreferenciasConta, modo: "migrar" | "gravar"): Promise<PreferenciasConta | null> {
  const res = await fetch("/api/conta/preferencias", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dados, modo }),
  }).catch(() => null);
  if (!res?.ok) return null;
  const j = (await res.json().catch(() => null)) as { dados?: unknown } | null;
  return j && contaAtual ? normalizarPreferencias(j.dados, contaAtual.papel) : {};
}

function aplicarDaNuvem(nuvem: PreferenciasConta, conta: Conta, so?: ChavePreferencia[]) {
  const mudou: ChavePreferencia[] = [];
  for (const k of so ?? chavesDoPapel(conta.papel)) {
    const v = nuvem[k];
    if (v === undefined) continue;
    if (JSON.stringify(lerLocal(k, conta)) === JSON.stringify(v)) continue;
    gravarLocal(k, v, conta);
    aplicarNaTela(k, v);
    mudou.push(k);
  }
  if (mudou.length && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENTO_PREFERENCIAS_CONTA, { detail: mudou }));
    window.dispatchEvent(new Event(EVENTO_ADMIN));
  }
}

let emAndamento: Promise<void> | null = null;

/** Abre o app logado: migra o aparelho (1ª vez), sobe pendentes e baixa a nuvem. */
export function sincronizarPreferenciasConta(id: string, papel: PapelConta): Promise<void> {
  contaAtual = { id, papel };
  if (emAndamento) return emAndamento;
  const conta = contaAtual;
  emAndamento = (async () => {
    const nuvem = await lerNuvem(papel);
    if (!nuvem) return; // sem rede / sem tabela ainda: o aparelho segue como está
    const local: PreferenciasConta = {};
    for (const k of chavesDoPapel(papel)) {
      const v = lerLocal(k, conta);
      if (v !== undefined) (local as Record<string, unknown>)[k] = v;
    }
    const pendentesAntes = lerPendentes(id);
    const migrado = ler(chaveMigrado(id)) === "1";
    const plano = planejarSincronizacao({ nuvem, local, migrado, pendentes: pendentesAntes });
    let final: PreferenciasConta = { ...nuvem };

    if (temChaves(plano.pendentes)) {
      const r = await enviar(plano.pendentes, "gravar");
      if (r) {
        final = { ...final, ...r };
        // Só desmarca o que subiu E não foi editado de novo enquanto isso.
        const subiu = Object.keys(plano.pendentes) as ChavePreferencia[];
        gravarPendentes(id, lerPendentes(id).filter((k) => !subiu.includes(k)));
      }
    } else if (pendentesAntes.length) {
      gravarPendentes(id, lerPendentes(id).filter((k) => !pendentesAntes.includes(k)));
    }

    if (!migrado) {
      if (temChaves(plano.migrar)) {
        const r = await enviar(plano.migrar, "migrar");
        if (r) {
          final = { ...final, ...r };
          gravar(chaveMigrado(id), "1");
        }
      } else {
        gravar(chaveMigrado(id), "1");
      }
    }
    // A nuvem é a fonte: o que ela tem vira a cópia do aparelho (exceto
    // chave ainda pendente, que é mais nova aqui).
    const aindaPendentes = new Set(lerPendentes(id));
    aplicarDaNuvem(final, conta, chavesDoPapel(papel).filter((k) => !aindaPendentes.has(k)));
  })().finally(() => {
    emAndamento = null;
  });
  return emAndamento;
}

/** Logout: esquece a conta (a cópia local do tema continua, como antes). */
export function esquecerContaPreferencias() {
  contaAtual = null;
}

/**
 * Grava uma preferência: cópia local na hora + envio para a conta. Sem
 * conta (antes do login) fica só no aparelho, como antes. Devolve se a
 * nuvem confirmou.
 */
export async function salvarPreferenciaConta<K extends ChavePreferencia>(
  chave: K,
  valor: NonNullable<PreferenciasConta[K]>,
): Promise<boolean> {
  const conta = contaAtual;
  if (!conta) {
    // Sem login: só tema tem chave local fixa fora da conta.
    if (chave === "tema") gravar("bion-tema", String(valor));
    return false;
  }
  if (normalizarValor(chave, valor) === undefined || !chavesDoPapel(conta.papel).includes(chave)) {
    gravarLocal(chave, valor, conta);
    return false;
  }
  gravarLocal(chave, valor, conta);
  gravarPendentes(conta.id, [...lerPendentes(conta.id), chave]);
  const r = await enviar({ [chave]: valor } as PreferenciasConta, "gravar");
  if (!r) return false;
  // Desmarca só se o valor local ainda é o que subiu (outra edição pode ter vindo).
  if (JSON.stringify(lerLocal(chave, conta)) === JSON.stringify(normalizarValor(chave, valor))) {
    gravarPendentes(conta.id, lerPendentes(conta.id).filter((k) => k !== chave));
  }
  return true;
}

/** Para testes e telas: a conta que está sincronizando agora. */
export function contaPreferencias(): Conta | null {
  return contaAtual;
}
