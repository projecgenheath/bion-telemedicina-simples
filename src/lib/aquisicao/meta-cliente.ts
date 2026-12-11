/**
 * Ponte do navegador com o pixel da Meta.
 *
 * `dispararMeta` só publica um evento local; quem decide carregar o pixel é o
 * componente PixelMeta, e ele só carrega depois do consentimento. Sem
 * consentimento (ou sem NEXT_PUBLIC_META_PIXEL_ID) é um no-op.
 */

import { EVENTO_META } from "./consentimento";

export type NomeEventoMeta = "Lead" | "CompleteRegistration" | "InitiateCheckout" | "Purchase";

export type DetalheEventoMeta = {
  nome: NomeEventoMeta;
  dados?: Record<string, unknown>;
  /** Mesmo id do evento enviado pela API de Conversões (deduplicação). */
  eventId?: string;
};

/** Id estável o suficiente para casar navegador e servidor no mesmo evento. */
export function idEventoMeta(prefixo: string): string {
  const aleatorio =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `${prefixo}_${Date.now()}_${aleatorio}`.slice(0, 80);
}

export function dispararMeta(nome: NomeEventoMeta, dados?: Record<string, unknown>, eventId?: string): void {
  if (typeof window === "undefined") return;
  const detalhe: DetalheEventoMeta = { nome, ...(dados ? { dados } : {}), ...(eventId ? { eventId } : {}) };
  window.dispatchEvent(new CustomEvent<DetalheEventoMeta>(EVENTO_META, { detail: detalhe }));
}