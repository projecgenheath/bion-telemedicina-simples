"use client";

import { useEffect, useRef } from "react";
import { useBion } from "@/lib/bion-store";
import { lerStatusPagamento } from "../pagamento-stripe-cliente";
import { useRecarregarEstado } from "../useRemarcacaoComMulta";

const INTERVALO_MS = 3000;

/**
 * Enquanto a tela mostra consulta não paga, pergunta ao servidor.
 * Quando o pagamento já entrou, atualiza a lista. Não cobra e não grava pago.
 */
export function useSincronizarPagamento(ids: string[]) {
  const { refletirPagamentoConsulta } = useBion();
  const recarregar = useRecarregarEstado();
  const refletirRef = useRef(refletirPagamentoConsulta);
  const recarregarRef = useRef(recarregar);
  useEffect(() => {
    refletirRef.current = refletirPagamentoConsulta;
  }, [refletirPagamentoConsulta]);
  useEffect(() => {
    recarregarRef.current = recarregar;
  }, [recarregar]);

  const chave = [...ids].sort().join(",");

  useEffect(() => {
    const lista = chave ? chave.split(",") : [];
    if (!lista.length) return;
    let vivo = true;
    const ja = new Set<string>();

    const ler = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      for (const id of lista) {
        const s = await lerStatusPagamento(id);
        if (!vivo || !s?.pago) continue;
        if (!ja.has(id)) {
          ja.add(id);
          await recarregarRef.current();
        }
        if (!vivo) return;
        refletirRef.current(id, s.status);
      }
    };

    void ler();
    const t = window.setInterval(() => void ler(), INTERVALO_MS);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [chave]);
}
