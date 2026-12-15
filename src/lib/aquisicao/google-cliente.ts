/**
 * Ponte do navegador com a Google tag (Ads + GA4).
 *
 * `dispararGoogle` só publica um evento local; quem carrega o gtag.js é o
 * componente `GoogleTag`, e ele só carrega depois do consentimento. Sem
 * consentimento (ou sem ID configurado) é um no-op silencioso, igual à Meta.
 *
 * Nenhum evento leva dado de saúde. Não há Enhanced Conversions: e-mail,
 * telefone e outros dados do usuário nunca vão para o Google (15/12/2026).
 */

import { EVENTO_GOOGLE } from "./consentimento";

export type NomeEventoGoogle = "page_view" | "generate_lead" | "sign_up" | "purchase";

export type DetalheEventoGoogle = {
  nome: NomeEventoGoogle;
  dados?: Record<string, unknown>;
  /** Mesmo id do evento do navegador/servidor, para deduplicação. */
  eventId?: string;
};

/** Id estável o suficiente para casar navegador e servidor no mesmo evento. */
export function idEventoGoogle(prefixo: string): string {
  const aleatorio =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `${prefixo}_${Date.now()}_${aleatorio}`.slice(0, 80);
}

export function dispararGoogle(
  nome: NomeEventoGoogle,
  dados?: Record<string, unknown>,
  extra?: { eventId?: string },
): void {
  if (typeof window === "undefined") return;
  const detalhe: DetalheEventoGoogle = {
    nome,
    ...(dados ? { dados } : {}),
    ...(extra?.eventId ? { eventId: extra.eventId } : {}),
  };
  window.dispatchEvent(new CustomEvent<DetalheEventoGoogle>(EVENTO_GOOGLE, { detail: detalhe }));
}
