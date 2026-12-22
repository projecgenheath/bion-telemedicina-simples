"use client";

/**
 * Rastreamento de aquisição, só nas páginas públicas.
 *
 * Nunca monta em tela de saúde (consulta, triagem, prontuário, exames,
 * receitas, BION IA, lembretes, mensagens), no login/cadastro (/entrar) nem
 * dentro do app nativo. Nessas
 * telas nenhum pixel é carregado e nenhuma origem é gravada.
 */

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useAppNativo } from "@/lib/useAppNativo";
import { capturarOrigem } from "@/lib/aquisicao/atribuicao";
import { assinarConsentimento, instantaneoConsentimento } from "@/lib/aquisicao/consentimento";
import { rotaDeAcesso, rotaDeCaptacao } from "@/lib/aquisicao/rotas-medidas";
import { CHAVE_CONSULTA_PAGA_PENDENTE } from "@/lib/aquisicao/consulta-paga-ads";
import { BannerConsentimento } from "./BannerConsentimento";
import { GoogleTag } from "./GoogleTag";
import { PixelMeta } from "./PixelMeta";

/** Rotas em que a medição de anúncios é permitida (regra em lib pura). */
export { rotaDeCaptacao };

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

  // Desmontar não descarrega um pixel já baixado. Se alguém chega a /entrar por
  // navegação interna vindo de página medida, recarrega: o documento novo não tem nada.
  useEffect(() => {
    if (rotaDeAcesso(pathname) && (window.fbq || window.gtag)) window.location.reload();
  }, [pathname]);

  // Recusou a medição: a consulta paga anotada para o Google Ads é descartada.
  useEffect(() => {
    if (escolha !== "recusado") return;
    try {
      window.localStorage.removeItem(CHAVE_CONSULTA_PAGA_PENDENTE);
    } catch {
      /* storage bloqueado: não havia o que guardar */
    }
  }, [escolha]);

  if (nativo || !publica) return null;

  return (
    <>
      <BannerConsentimento />
      <PixelMeta ativo={aceito} />
      <GoogleTag ativo={aceito} />
    </>
  );
}