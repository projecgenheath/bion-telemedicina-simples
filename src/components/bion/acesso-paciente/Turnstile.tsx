"use client";

import { useEffect, useRef } from "react";

const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type Api = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
const api = () => (window as unknown as { turnstile?: Api }).turnstile;

let carga: Promise<void> | null = null;
function carregar(): Promise<void> {
  carga ??= new Promise<void>((ok, falhou) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => {
      carga = null;
      s.remove();
      falhou(new Error("turnstile"));
    };
    document.head.appendChild(s);
  });
  return carga;
}

/** Widget do Turnstile. O token vale uma vez: troque a key para pedir outro. */
export function Turnstile({ chave, onToken, onErro }: { chave: string; onToken: (t: string) => void; onErro: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const cb = useRef({ onToken, onErro });
  useEffect(() => {
    cb.current = { onToken, onErro };
  });

  useEffect(() => {
    let id: string | null = null;
    let vivo = true;
    carregar()
      .then(() => {
        if (!vivo || !caixa.current) return;
        id =
          api()?.render(caixa.current, {
            sitekey: chave,
            language: "pt-br",
            size: "flexible",
            callback: (t: string) => cb.current.onToken(t),
            "expired-callback": () => cb.current.onToken(""),
            "error-callback": () => {
              cb.current.onToken("");
              cb.current.onErro();
              return true;
            },
          }) ?? null;
      })
      .catch(() => vivo && cb.current.onErro());
    return () => {
      vivo = false;
      if (id) api()?.remove(id);
    };
  }, [chave]);

  return <div ref={caixa} className="min-h-[65px]" />;
}
