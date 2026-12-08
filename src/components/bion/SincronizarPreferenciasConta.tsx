"use client";

import { useEffect } from "react";
import { useBion } from "@/lib/bion-store";
import { sincronizarPreferenciasConta } from "@/lib/preferencias-conta";

/**
 * Sem tela: ao abrir o app logado, sincroniza as preferências da conta
 * (tema, densidade, tour, grade da agenda) entre a nuvem e este aparelho.
 * Roda de novo quando a conta muda e quando o app volta a ficar visível
 * (pendências feitas sem rede sobem assim que der).
 */
export function SincronizarPreferenciasConta() {
  const { autenticado, carregando, precisaTrocarSenha, sessao } = useBion();
  const id = sessao?.id;
  const papel = sessao?.role === "medico" ? "MEDICO" : sessao?.role === "admin" ? "ADMIN" : sessao?.role === "paciente" ? "PACIENTE" : null;

  useEffect(() => {
    if (carregando || !autenticado || precisaTrocarSenha || !id || !papel) return;
    void sincronizarPreferenciasConta(id, papel);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void sincronizarPreferenciasConta(id, papel);
    };
    const aoReconectar = () => void sincronizarPreferenciasConta(id, papel);
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("online", aoReconectar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("online", aoReconectar);
    };
  }, [autenticado, carregando, precisaTrocarSenha, id, papel]);

  return null;
}
