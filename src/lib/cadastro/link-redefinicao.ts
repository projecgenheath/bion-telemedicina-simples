/**
 * Link de redefinição de senha enviado pelo próprio app (dez/2026).
 *
 * Antes o e-mail do Supabase levava a /auth/v1/verify, que devolvia um
 * `code` PKCE para /auth/callback. Isso quebrava de dois jeitos:
 *  - o `code` só abre no navegador que pediu o link (cookie code_verifier);
 *    aberto no app de e-mail/outro navegador do celular, dava
 *    "PKCE code verifier not found in storage" → "link expirou";
 *  - se o endereço de volta não estava nas Redirect URLs do Supabase, ele
 *    caía no Site URL (a página inicial), que ignora o `code`.
 *
 * Agora o app gera o token com a service role (generateLink, sem enviar o
 * e-mail do Supabase) e manda pelo SMTP da BION um link direto para
 * /redefinir-senha/link?token_hash=…&tipo=recovery. O token_hash é conferido
 * com verifyOtp no servidor, sem cookie PKCE: funciona em qualquer navegador
 * e em qualquer um dos três endereços do app.
 */

export const ORIGENS_APP_BION: readonly string[] = [
  "https://bionsaude.app",
  "https://www.bionsaude.app",
  "https://bion-telemedicina-simples.vercel.app",
];

export const CAMINHO_LINK_REDEFINICAO = "/redefinir-senha/link";

/**
 * Endereço do app que vai no link: o mesmo em que a pessoa pediu (um dos três
 * endereços oficiais, ou localhost em desenvolvimento). Qualquer outro Host
 * cai em https://bionsaude.app, para o e-mail nunca levar a outro site.
 */
export function origemDoLinkRedefinicao(origemPedido: string | null | undefined): string {
  if (origemPedido) {
    try {
      const u = new URL(origemPedido);
      const host = u.hostname.toLowerCase();
      if (u.protocol === "https:" && ORIGENS_APP_BION.includes(u.origin.toLowerCase())) return u.origin.toLowerCase();
      if (host === "localhost" || host === "127.0.0.1") return u.origin;
    } catch {
      /* cai no padrão */
    }
  }
  return "https://bionsaude.app";
}

export function urlLinkRedefinicao(origemPedido: string | null | undefined, tokenHash: string): string {
  const q = new URLSearchParams({ token_hash: tokenHash, tipo: "recovery" });
  return `${origemDoLinkRedefinicao(origemPedido)}${CAMINHO_LINK_REDEFINICAO}?${q.toString()}`;
}

/** token_hash do Supabase: letras, números, "-", "_" (e "." por segurança). */
export function tokenHashValido(v: unknown): v is string {
  return typeof v === "string" && v.length >= 16 && v.length <= 512 && /^[A-Za-z0-9._-]+$/.test(v);
}
