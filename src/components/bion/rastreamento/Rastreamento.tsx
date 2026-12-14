"use client";

/**
 * Rastreamento de aquisição, só nas páginas públicas.
 *
 * Nunca monta em tela de saúde (consulta, triagem, prontuário, exames,
 * receitas, BION IA, lembretes, mensagens) nem dentro do app nativo. Nessas
 * telas nenhum pixel é carregado e nenhuma origem é gravada.
 */

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useAppNativo } from "@/lib/useAppNativo";
import { capturarOrigem } from "@/lib/aquisicao/atribuicao";
import { assinarConsentimento, instantaneoConsentimento } from "@/lib/aquisicao/consentimento";
import { BannerConsentimento } from "./BannerConsentimento";
import { PixelMeta } from "./PixelMeta";

/** Rotas em que a medição de anúncios é permitida. */
export function rotaDeCaptacao(pathname: string): boolean {
  const p = pathname.split("?")[0].replace(/\/+$/, "") || "/";
  return p === "/" || p === "/entrar" || p.startsWith("/entrar/") || p.startsWith("/p/");
}

export function Rastreamento() {
  const pathname = usePathname() || "/";
  // useAppNativo/useSyncExternalStore: sem setState dentro de efeito e sem
  // divergência de hidratação (servidor sempre vê "não nativo" e "sem escolha").
  const nativo = useAppNativo();
  const escolha = useSyncExternalStore(assinarConsentimento, instantaneoConsentimento, () => null);
  const publica = rotaDeCaptacao(pathname);
  const aceito = escolha === "aceito";

  useEffect(() => {
    if (!publica || nativo || !aceito) return;
    capturarOrigem(window.location.href, document.referrer);
  }, [pathname, publica, nativo, aceito]);

  if (nativo || !publica) return null;

  return (
    <>
      <BannerConsentimento />
      <PixelMeta ativo={aceito} />
    </>
  );
}