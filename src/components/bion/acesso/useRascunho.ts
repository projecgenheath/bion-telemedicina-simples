"use client";

import { useEffect, useState } from "react";

function lerRascunho<T extends Record<string, unknown>>(chave: string, inicial: T, semGuardar: (keyof T)[]): { form: T; etapa: number } {
  const out = { form: { ...inicial }, etapa: 0 };
  try {
    if (typeof window === "undefined") return out;
    const bruto = sessionStorage.getItem(chave);
    if (!bruto) return out;
    const r = JSON.parse(bruto) as { form?: Partial<T>; etapa?: number };
    if (r.form && typeof r.form === "object") {
      for (const k of Object.keys(inicial) as (keyof T)[]) {
        if (semGuardar.includes(k)) continue;
        const x = r.form[k];
        if (typeof x === typeof inicial[k] && x !== "") out.form[k] = x as T[keyof T];
      }
    }
    if (typeof r.etapa === "number" && r.etapa >= 0 && r.etapa < 10) out.etapa = r.etapa;
  } catch {
    /* sem sessionStorage ou rascunho inválido */
  }
  return out;
}

/**
 * Rascunho do cadastro nesta aba (sessionStorage). No app (WebView), abrir os
 * Termos troca a página e, ao voltar, o formulário recomeçava do zero. Senha
 * NUNCA é guardada (campos em `semGuardar`). Some ao concluir o cadastro.
 */
export function useRascunho<T extends Record<string, unknown>>(chave: string, inicial: T, semGuardar: (keyof T)[] = []) {
  // Lido no primeiro render: as telas de cadastro só montam no navegador
  // (/entrar e /entrar/completar mostram o carregando antes).
  const [lido0] = useState(() => lerRascunho<T>(chave, inicial, semGuardar));
  const [valor, setValor] = useState<T>(lido0.form);
  const [etapa, setEtapa] = useState(lido0.etapa);

  useEffect(() => {
    try {
      const form: Partial<T> = {};
      for (const k of Object.keys(valor) as (keyof T)[]) if (!semGuardar.includes(k)) form[k] = valor[k];
      sessionStorage.setItem(chave, JSON.stringify({ form, etapa }));
    } catch {
      /* sem sessionStorage */
    }
  }, [chave, valor, etapa]);

  const limpar = () => {
    try {
      sessionStorage.removeItem(chave);
    } catch {
      /* ignora */
    }
  };

  return { valor, setValor, etapa, setEtapa, limpar };
}
