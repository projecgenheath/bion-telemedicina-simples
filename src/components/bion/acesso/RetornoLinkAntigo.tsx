"use client";

import { useEffect } from "react";

/**
 * Links de e-mail do Supabase que caem no Site URL, a página inicial, quando
 * o endereço de volta não está nas Redirect URLs: /?code=… ou
 * /#error=…&error_code=otp_expired. A página inicial ignorava isso e a
 * pessoa via só a home.
 *
 * Hoje esses links são, na prática, os de CONFIRMAÇÃO DE CADASTRO (paciente
 * e médico): o cadastro pede volta em bionsaude.app/auth/callback, que o
 * Supabase troca pelo Site URL (domínio antigo). Os links de redefinição de
 * senha novos vão direto para /redefinir-senha/link (PR #349).
 *
 *  - /?code=…  → /auth/callback?tipo=confirmacao&code=… (entra se o link foi
 *    aberto no mesmo navegador do cadastro; senão, como o Supabase já
 *    confirmou o e-mail antes de voltar, manda entrar com a senha).
 *  - erro no hash/na busca → /entrar?erro=link-email.
 * Antes (PR #349) tudo isso era tratado como redefinição de senha e mostrava
 * "Este link de redefinição expirou ou já foi usado" para quem só confirmava
 * o cadastro.
 */
export function RetornoLinkAntigo() {
  useEffect(() => {
    const busca = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const code = busca.get("code");
    if (code) {
      window.location.replace(`/auth/callback?tipo=confirmacao&code=${encodeURIComponent(code)}`);
      return;
    }
    const erro = busca.get("error") ?? hash.get("error");
    const codigoErro = busca.get("error_code") ?? hash.get("error_code");
    if (erro || codigoErro) {
      window.location.replace("/entrar?erro=link-email");
    }
  }, []);
  return null;
}
