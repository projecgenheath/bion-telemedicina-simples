"use client";

import { useEffect } from "react";

/**
 * Links de redefinição ANTIGOS (e-mail do Supabase, até dez/2026) que o
 * Supabase mandou para o Site URL, a página inicial: /?code=… ou
 * /#error=…&error_code=otp_expired. A página inicial ignorava isso e a
 * pessoa via só a home.
 *
 *  - /?code=…  → /auth/callback?tipo=recovery&code=… (funciona se o link foi
 *    aberto no mesmo navegador que pediu; senão mostra o aviso de link
 *    expirado em /entrar, com a opção de pedir outro).
 *  - erro no hash/na busca → /entrar?erro=redefinir-expirado.
 * Os links novos vão direto para /redefinir-senha/link.
 */
export function RetornoLinkAntigo() {
  useEffect(() => {
    const busca = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const code = busca.get("code");
    if (code) {
      window.location.replace(`/auth/callback?tipo=recovery&code=${encodeURIComponent(code)}`);
      return;
    }
    const erro = busca.get("error") ?? hash.get("error");
    const codigoErro = busca.get("error_code") ?? hash.get("error_code");
    if (erro || codigoErro) {
      window.location.replace("/entrar?erro=redefinir-expirado");
    }
  }, []);
  return null;
}
