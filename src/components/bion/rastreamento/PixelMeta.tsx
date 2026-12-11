"use client";

/**
 * Pixel da Meta (navegador).
 *
 * - Só carrega com NEXT_PUBLIC_META_PIXEL_ID válido E consentimento aceito.
 * - PageView a cada troca de página pública (landing/perfil/entrar).
 * - Eventos do funil chegam por `dispararMeta` (Lead, CompleteRegistration,
 *   InitiateCheckout, Purchase) e nunca levam dado de saúde.
 * - O Purchase do navegador usa o mesmo event_id do servidor; a Meta conta
 *   uma vez só.
 */

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { EVENTO_META } from "@/lib/aquisicao/consentimento";
import type { DetalheEventoMeta } from "@/lib/aquisicao/meta-cliente";

type FbqFn = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  loaded: boolean;
  version: string;
  push: (...args: unknown[]) => void;
};

declare global {
  interface Window {
    fbq?: FbqFn;
    _fbq?: FbqFn;
  }
}

function pixelIdConfigurado(): string | null {
  const id = (process.env.NEXT_PUBLIC_META_PIXEL_ID || "").trim();
  return /^\d{6,20}$/.test(id) ? id : null;
}

/** Cria o stub do fbq e baixa o fbevents.js uma única vez. */
function carregarPixel(pixelId: string): boolean {
  if (typeof window === "undefined") return false;
  if (!window.fbq) {
    const fbq = function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    } as FbqFn;
    fbq.queue = [];
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.push = (...args: unknown[]) => fbq(...args);
    window.fbq = fbq;
    window._fbq = fbq;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);
  }
  window.fbq?.("init", pixelId);
  return true;
}

export function PixelMeta({ ativo }: { ativo: boolean }) {
  const pathname = usePathname();
  const primeiraPagina = useRef(true);

  useEffect(() => {
    if (!ativo) return;
    const id = pixelIdConfigurado();
    if (!id) return;
    if (carregarPixel(id)) window.fbq?.("track", "PageView");
  }, [ativo]);

  useEffect(() => {
    if (!ativo || !window.fbq) return;
    const ouvir = (evento: Event) => {
      const d = (evento as CustomEvent<DetalheEventoMeta>).detail;
      if (!d?.nome) return;
      if (d.eventId) window.fbq?.("track", d.nome, d.dados ?? {}, { eventID: d.eventId });
      else window.fbq?.("track", d.nome, d.dados ?? {});
    };
    window.addEventListener(EVENTO_META, ouvir);
    return () => window.removeEventListener(EVENTO_META, ouvir);
  }, [ativo]);

  useEffect(() => {
    if (!ativo) return;
    // O primeiro PageView já saiu no init; este cobre a navegação interna.
    if (primeiraPagina.current) {
      primeiraPagina.current = false;
      return;
    }
    if (typeof window !== "undefined" && window.fbq) window.fbq("track", "PageView");
  }, [pathname, ativo]);

  return null;
}