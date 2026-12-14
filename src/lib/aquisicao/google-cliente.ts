/**
 * Ponte do navegador com a Google tag (Ads + GA4).
 *
 * `dispararGoogle` só publica um evento local; quem carrega o gtag.js é o
 * componente `GoogleTag`, e ele só carrega depois do consentimento. Sem
 * consentimento (ou sem ID configurado) é um no-op silencioso, igual à Meta.
 *
 * Nenhum evento leva dado de saúde. E-mail e telefone só saem daqui já em
 * SHA-256, para o Enhanced Conversions.
 */

import { EVENTO_GOOGLE } from "./consentimento";

export type NomeEventoGoogle = "page_view" | "generate_lead" | "sign_up" | "purchase";

export type DetalheEventoGoogle = {
  nome: NomeEventoGoogle;
  dados?: Record<string, unknown>;
  /** Mesmo id do evento do navegador/servidor, para deduplicação. */
  eventId?: string;
  /** Dados do paciente para o Enhanced Conversions (hasheados antes de enviar). */
  usuario?: { email?: string | null; telefone?: string | null };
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
  extra?: { eventId?: string; usuario?: DetalheEventoGoogle["usuario"] },
): void {
  if (typeof window === "undefined") return;
  const detalhe: DetalheEventoGoogle = {
    nome,
    ...(dados ? { dados } : {}),
    ...(extra?.eventId ? { eventId: extra.eventId } : {}),
    ...(extra?.usuario ? { usuario: extra.usuario } : {}),
  };
  window.dispatchEvent(new CustomEvent<DetalheEventoGoogle>(EVENTO_GOOGLE, { detail: detalhe }));
}

/**
 * SHA-256 em hexadecimal. O Google exige o hash no navegador, nunca o dado em
 * claro. Sem `crypto.subtle` (contexto inseguro) devolve null: nenhum dado
 * pessoal sai sem hash.
 */
export async function hashSha256(texto: string): Promise<string | null> {
  try {
    const dados = new TextEncoder().encode(texto);
    const digest = await crypto.subtle.digest("SHA-256", dados);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}
