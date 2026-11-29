"use client";

import { useCallback, useEffect, useState } from "react";

export type RespostaApi<T> = { status: number; dados: T | null; erro: string | null };

/** Prazo de uma chamada do admin: sem isto, uma conexão pendurada deixa o botão em "Enviando…" para sempre. */
export const PRAZO_API_MS = 20000;

/** fetch com a sessão do navegador; nunca lança (status 0 = sem conexão ou prazo). */
export async function chamarApi<T>(url: string, init?: RequestInit): Promise<RespostaApi<T>> {
  try {
    const r = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(PRAZO_API_MS),
    });
    const corpo = await r.text().catch(() => "");
    let j: (T & { erro?: string }) | null = null;
    if (corpo.trim()) {
      try {
        j = JSON.parse(corpo) as T & { erro?: string };
      } catch {
        j = null;
      }
    }
    if (!r.ok) return { status: r.status, dados: null, erro: j?.erro || `O servidor respondeu ${r.status}.` };
    // 2xx com corpo que não é JSON não confirma nada: sem erro explícito, a tela
    // fechava o formulário como se a ação tivesse sido aceita.
    if (corpo.trim() && j === null) {
      return { status: r.status, dados: null, erro: "O servidor respondeu sem confirmar a ação." };
    }
    return { status: r.status, dados: j as T, erro: null };
  } catch (e) {
    const prazo = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return {
      status: 0,
      dados: null,
      erro: prazo
        ? "O servidor não respondeu a tempo. Confira se a ação foi concluída antes de repetir."
        : "Sem conexão com o servidor.",
    };
  }
}

/**
 * Leitura de uma rota GET. `url = null` não busca nada. "carregando" é
 * derivado (a resposta guardada é de outra chave), sem setState síncrono no efeito.
 */
export function useRecurso<T>(url: string | null) {
  const [versao, setVersao] = useState(0);
  const chave = url ? `${url}#${versao}` : null;
  const [estado, setEstado] = useState<{ chave: string | null; url: string | null; resp: RespostaApi<T> | null; anterior: T | null }>({
    chave: null,
    url: null,
    resp: null,
    anterior: null,
  });

  useEffect(() => {
    if (!url || !chave) return;
    let vivo = true;
    void chamarApi<T>(url).then((resp) => {
      if (vivo) setEstado((e) => ({ chave, url, resp, anterior: resp.dados ?? (e.url === url ? e.anterior : null) }));
    });
    return () => {
      vivo = false;
    };
  }, [url, chave]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  const atual = estado.chave === chave ? estado.resp : null;
  return {
    /** Mantém o último dado bom enquanto recarrega (a lista não "pisca"). */
    dados: atual?.dados ?? (atual || estado.url !== url ? null : estado.anterior),
    erro: atual?.erro ?? null,
    status: atual?.status ?? null,
    carregando: Boolean(url) && !atual,
    recarregar,
  };
}
