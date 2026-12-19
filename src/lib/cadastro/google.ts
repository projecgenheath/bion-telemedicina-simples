"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { estaNoAppNativo } from "@/lib/app-nativo";

/**
 * Login com Google (dez/2026) — lado do navegador.
 *
 * Web: signInWithOAuth (PKCE) → Google → Supabase → /auth/callback.
 *
 * App Android (Capacitor carregando o site): o Google RECUSA login dentro de
 * WebView ("disallowed_useragent"). Por isso, no app, a página do Google
 * abre no navegador do celular (o Capacitor manda para fora qualquer
 * endereço fora de allowNavigation) e a volta vem pelo esquema
 * br.com.bion.app://auth/callback, que o MainActivity recebe e reabre como
 * /auth/callback DENTRO do app (o code_verifier do PKCE está no cookie do
 * WebView). Só o APK novo sabe fazer isso; ele se identifica com
 * "BionApp/oauth1" no user agent. No APK antigo o botão não aparece.
 */
export const ESQUEMA_APP = "br.com.bion.app";
export const MARCA_APP_OAUTH = "BionApp/oauth1";

export type PerfilCadastro = "paciente" | "medico";
/** "login": veio do botão da tela de login (a pessoa escolhe o perfil depois, se for conta nova). */
export type OrigemGoogle = PerfilCadastro | "login";

function appSabeVoltarDoGoogle(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent.includes(MARCA_APP_OAUTH);
}

let cacheProvedor: Promise<boolean> | null = null;

/** O provedor Google está ligado no Supabase? (via /api/auth/provedores) */
function googleLigadoNoSupabase(): Promise<boolean> {
  if (cacheProvedor) return cacheProvedor;
  cacheProvedor = fetch("/api/auth/provedores")
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { google?: boolean } | null) => Boolean(j?.google))
    .catch(() => false);
  return cacheProvedor;
}

/**
 * Mostra o botão só quando ele funciona: provedor ligado no Supabase e, no
 * app, só no APK que sabe voltar do navegador.
 */
export function useGoogleDisponivel(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let vivo = true;
    if (estaNoAppNativo() && !appSabeVoltarDoGoogle()) return;
    void googleLigadoNoSupabase().then((v) => {
      if (vivo) setOk(v);
    });
    return () => {
      vivo = false;
    };
  }, []);
  return ok;
}

export async function entrarComGoogle(perfil: OrigemGoogle, voltar?: string | null): Promise<{ ok: boolean; erro?: string }> {
  try {
    const supabase = createSupabaseBrowserClient();
    const q = new URLSearchParams({ perfil });
    if (voltar) q.set("voltar", voltar);
    const nativo = estaNoAppNativo();
    const redirectTo = nativo
      ? `${ESQUEMA_APP}://auth/callback?${q.toString()}`
      : `${window.location.origin}/auth/callback?${q.toString()}`;
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        skipBrowserRedirect: true,
        queryParams: { prompt: "select_account" },
      },
    });
    if (error || !data?.url) return { ok: false, erro: "Não foi possível abrir o login do Google agora." };
    window.location.assign(data.url);
    return { ok: true };
  } catch {
    return { ok: false, erro: "Não foi possível abrir o login do Google agora." };
  }
}

/** Mensagem para o ?erro= que o /auth/callback devolve em /entrar. */
export function mensagemErroLogin(codigo: string | null): string | null {
  switch (codigo) {
    case "google":
      return "Não foi possível entrar com o Google. Tente de novo ou use e-mail e senha.";
    case "google-cancelado":
      return "Login com o Google cancelado.";
    case "vinculo":
      return "Já existe uma conta BION com este e-mail. Entre com e-mail e senha (depois você pode usar o Google).";
    case "suspensa":
      return "Sua conta está suspensa. Fale com o suporte.";
    case "inativa":
      return "Sua conta está inativa. Fale com o suporte.";
    case "redefinir-expirado":
      return "Este link de redefinição expirou ou já foi usado. Peça um novo em Entrar → Esqueci minha senha.";
    case "confirmar-entrar-com-senha":
      return "Não foi possível entrar por este link neste navegador. Se você estava confirmando seu cadastro, o e-mail já foi confirmado: entre com seu e-mail e senha.";
    case "link-email":
      return "Este link do e-mail expirou ou já foi usado. Se era a confirmação do cadastro, tente entrar com seu e-mail e senha. Se era para criar uma nova senha, peça outro em Esqueci minha senha.";
    case "redefinir-sem-conta":
      return "Este login não está vinculado a uma conta BION. Entre com e-mail e senha.";
    default:
      return null;
  }
}
