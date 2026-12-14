"use client";

import { useEffect } from "react";
import { toqueDaUrl } from "@/lib/aquisicao/atribuicao";
import { consentimentoMarketingAtivo } from "@/lib/aquisicao/consentimento";

/**
 * Conta uma visita da landing no servidor (`POST /api/visitas`).
 *
 * Sem cookie e sem identificador: manda só a página e as UTMs da URL. O
 * `fbclid` vai apenas quando a pessoa já aceitou a medição; do contrário o
 * servidor grava `null`. Falha aqui nunca quebra a página.
 */
export function VisitasLanding() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const toque = toqueDaUrl(window.location.href, document.referrer || null);
    const consentiu = consentimentoMarketingAtivo();

    const corpo = {
      pagina: window.location.pathname,
      utm_source: toque?.utmSource ?? null,
      utm_medium: toque?.utmMedium ?? null,
      utm_campaign: toque?.utmCampaign ?? null,
      utm_content: toque?.utmContent ?? null,
      utm_term: toque?.utmTerm ?? null,
      fbclid: consentiu ? toque?.fbclid ?? null : null,
      consentimento: consentiu ? 1 : 0,
    };

    void fetch("/api/visitas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      keepalive: true,
    }).catch(() => {});
  }, []);

  return null;
}
