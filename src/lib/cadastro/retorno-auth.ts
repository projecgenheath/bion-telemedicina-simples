/**
 * Para onde o link do e-mail de confirmação deve voltar.
 * Localhost e "null" não abrem no celular: nesses casos usa a URL pública.
 */
export const URL_PUBLICA_PADRAO = "https://bion-telemedicina-simples.vercel.app";

export function origemHttpsPublica(v: string | null | undefined): string | null {
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  if (!host || host === "null" || host === "localhost" || host.endsWith(".localhost")) return null;
  return u.origin;
}

/** Origem do pedido, senão NEXT_PUBLIC_APP_URL, senão o site público. */
export function origemDoRetornoAuth(origemPedido: string | null | undefined, appUrl: string | null | undefined): string {
  return origemHttpsPublica(origemPedido) ?? origemHttpsPublica(appUrl) ?? URL_PUBLICA_PADRAO;
}

export function urlRetornoAuth(origemPedido: string | null | undefined, appUrl: string | null | undefined): string {
  return `${origemDoRetornoAuth(origemPedido, appUrl)}/auth/callback`;
}
