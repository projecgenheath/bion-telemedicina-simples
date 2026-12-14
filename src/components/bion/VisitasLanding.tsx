"use client";

import { useEffect, useRef } from "react";
import { toqueDaUrl } from "@/lib/aquisicao/atribuicao";
import { assinarConsentimento, consentimentoMarketingAtivo } from "@/lib/aquisicao/consentimento";

/**
 * Conta uma visita no servidor (`POST /api/visitas`) e, se a pessoa aceitar o
 * banner depois de a pagina abrir, pede a atribuicao na mesma linha
 * (`PATCH /api/visitas`).
 *
 * Sem cookie e sem identificador de aparelho: manda so a pagina e as UTMs da
 * URL, e guarda o id que o servidor devolve **apenas na memoria da aba** para
 * o aceite atualizar a mesma linha. Nada vai para cookie, localStorage,
 * sessionStorage ou URL. Se a pagina recarregar, o id se perde e a visita nova
 * fica sem hash: imprecisao de contagem agregada, nada ligado a pessoa.
 *
 * Falha aqui nunca quebra a pagina.
 */
export function VisitasLanding() {
  const envio = useRef<Promise<string | null> | null>(null);
  const jaPediuAtribuicao = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const toque = toqueDaUrl(window.location.href, document.referrer || null);
    const pagina = window.location.pathname;
    const fbclid = toque?.fbclid ?? null;

    function corpo(consentiu: boolean) {
      return {
        pagina,
        utm_source: toque?.utmSource ?? null,
        utm_medium: toque?.utmMedium ?? null,
        utm_campaign: toque?.utmCampaign ?? null,
        utm_content: toque?.utmContent ?? null,
        utm_term: toque?.utmTerm ?? null,
        fbclid: consentiu ? fbclid : null,
        consentimento: consentiu ? 1 : 0,
      };
    }

    if (!envio.current) {
      envio.current = fetch("/api/visitas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo(consentimentoMarketingAtivo())),
        keepalive: true,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { visitaId?: string } | null) => (typeof j?.visitaId === "string" ? j.visitaId : null))
        .catch(() => null);
    }

    return assinarConsentimento(() => {
      if (jaPediuAtribuicao.current || !consentimentoMarketingAtivo()) return;
      jaPediuAtribuicao.current = true;
      if (!fbclid) return;

      void envio.current?.then((visitaId) => {
        if (!visitaId) return;
        return fetch("/api/visitas", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ visitaId, fbclid, consentimento: 1 }),
          keepalive: true,
        }).catch(() => {});
      });
    });
  }, []);

  return null;
}
