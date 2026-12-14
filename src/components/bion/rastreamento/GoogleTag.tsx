"use client";

/**
 * Google tag (Ads + GA4), irmã do PixelMeta.
 *
 * - Só carrega com `NEXT_PUBLIC_GOOGLE_ADS_ID` (AW-...) ou
 *   `NEXT_PUBLIC_GA4_ID` (G-...) válido **e** consentimento aceito. Sem ID, o
 *   componente é inerte: nenhum script, nenhum cookie.
 * - O primeiro comando enviado ao gtag é o Consent Mode v2 com os quatro
 *   estados negados; logo em seguida vêm os estados liberados, porque o script
 *   só é baixado depois do aceite.
 * - `page_view` a cada página pública; `generate_lead`, `sign_up` e `purchase`
 *   chegam por `dispararGoogle` e seguem para o GA4 e para a conversão do Ads
 *   (quando o rótulo existe).
 * - Enhanced Conversions: e-mail e telefone saem daqui já em SHA-256, nunca em
 *   claro, e só com consentimento.
 * - Nunca é montado em tela de saúde: quem decide é o `Rastreamento`.
 */

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { EVENTO_GOOGLE } from "@/lib/aquisicao/consentimento";
import { hashSha256, type DetalheEventoGoogle } from "@/lib/aquisicao/google-cliente";
import {
  emailNormalizado,
  estadosConsentimento,
  idAds,
  idGa4,
  linkConversao,
  rotuloConversao,
  telefoneNormalizado,
  type EventoComConversao,
} from "@/lib/aquisicao/google-logica";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

type Config = {
  ads: string | null;
  ga4: string | null;
  /** IDs para onde todo evento vai. */
  destinos: string[];
  /** Consulta paga como conversão do Ads (rótulo da conta). */
  conversoes: Partial<Record<EventoComConversao, string>>;
  debug: boolean;
};

/** Lê o ambiente. Sem ID válido devolve null e nada carrega. */
function lerConfig(): Config | null {
  const ads = idAds(process.env.NEXT_PUBLIC_GOOGLE_ADS_ID);
  const ga4 = idGa4(process.env.NEXT_PUBLIC_GA4_ID);
  if (!ads && !ga4) return null;

  const destinos = [ads, ga4].filter((v): v is string => Boolean(v));
  const conversoes: Config["conversoes"] = {};
  const lead = linkConversao(ads, rotuloConversao(process.env.NEXT_PUBLIC_GOOGLE_ADS_LABEL_CADASTRO_INICIO));
  const cadastro = linkConversao(ads, rotuloConversao(process.env.NEXT_PUBLIC_GOOGLE_ADS_LABEL_CADASTRO_CONCLUIDO));
  const compra = linkConversao(ads, rotuloConversao(process.env.NEXT_PUBLIC_GOOGLE_ADS_LABEL_CONSULTA_PAGA));
  if (lead) conversoes.generate_lead = lead;
  if (cadastro) conversoes.sign_up = cadastro;
  if (compra) conversoes.purchase = compra;

  return { ads, ga4, destinos, conversoes, debug: process.env.NEXT_PUBLIC_GOOGLE_DEBUG === "1" };
}

/** Cria o gtag e baixa o gtag.js uma única vez, já com o consentimento. */
function carregarTag(config: Config): void {
  if (typeof window === "undefined") return;

  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = function (...args: unknown[]) {
      window.dataLayer?.push(args);
    };
    // Consent Mode v2: o primeiro comando é o estado negado; o aceite veio
    // antes do download, então logo depois vem o granted.
    window.gtag("consent", "default", { ...estadosConsentimento(false), wait_for_update: 500 });
  }
  window.gtag("consent", "update", estadosConsentimento(true));

  if (!document.querySelector("script[data-bion-google-tag]")) {
    const script = document.createElement("script");
    script.async = true;
    script.dataset.bionGoogleTag = "1";
    script.src = `https://www.googletagmanager.com/gtag/js?id=${config.ads ?? config.ga4}`;
    document.head.appendChild(script);
  }

  window.gtag("js", new Date());
  for (const destino of config.destinos) {
    window.gtag("config", destino, { send_page_view: false, ...(config.debug ? { debug_mode: true } : {}) });
  }
}

export function GoogleTag({ ativo }: { ativo: boolean }) {
  const pathname = usePathname();
  const primeiraPagina = useRef(true);
  const configurado = useRef(false);

  useEffect(() => {
    if (!ativo || configurado.current) return;
    const config = lerConfig();
    if (!config) return;
    configurado.current = true;
    carregarTag(config);

    const enviarPagina = (caminho: string) => {
      window.gtag?.("event", "page_view", {
        page_path: caminho,
        ...(config.destinos.length ? { send_to: config.destinos } : {}),
      });
    };
    enviarPagina(pathname);
  }, [ativo, pathname]);

  useEffect(() => {
    if (!ativo || !configurado.current) return;

    const ouvir = (evento: Event) => {
      const d = (evento as CustomEvent<DetalheEventoGoogle>).detail;
      if (!d?.nome) return;
      const config = lerConfig();
      if (!config) return;

      const destino = d.nome === "page_view" ? null : config.conversoes[d.nome as EventoComConversao];
      const para = [config.ga4, destino].filter((v): v is string => Boolean(v));
      const params: Record<string, unknown> = {
        ...(d.dados ?? {}),
        ...(d.eventId ? { event_id: d.eventId } : {}),
        ...(para.length ? { send_to: para.length === 1 ? para[0] : para } : {}),
      };

      void (async () => {
        // Enhanced Conversions: hash no navegador, só com consentimento.
        const email = emailNormalizado(d.usuario?.email);
        const telefone = telefoneNormalizado(d.usuario?.telefone);
        const dados: Record<string, string> = {};
        if (email) {
          const h = await hashSha256(email);
          if (h) dados.sha256_email_address = h;
        }
        if (telefone) {
          const h = await hashSha256(telefone);
          if (h) dados.sha256_phone_number = h;
        }
        if (Object.keys(dados).length) window.gtag?.("set", "user_data", dados);
        window.gtag?.("event", d.nome, params);
      })();
    };

    window.addEventListener(EVENTO_GOOGLE, ouvir);
    return () => window.removeEventListener(EVENTO_GOOGLE, ouvir);
  }, [ativo]);

  useEffect(() => {
    if (!ativo || !configurado.current) return;
    // A primeira página já saiu no carregamento; este cobre a navegação interna.
    if (primeiraPagina.current) {
      primeiraPagina.current = false;
      return;
    }
    window.gtag?.("event", "page_view", {
      page_path: pathname,
      ...(lerConfig()?.destinos.length ? { send_to: lerConfig()?.destinos } : {}),
    });
  }, [pathname, ativo]);

  return null;
}
