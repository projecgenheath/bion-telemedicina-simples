import "server-only";

/**
 * Cloudflare Turnstile (proteção contra robôs). Duas variáveis:
 *   NEXT_PUBLIC_TURNSTILE_SITE_KEY — pública, desenha o widget;
 *   TURNSTILE_SECRET_KEY           — só no servidor, confere o token.
 *
 * Em produção é fail-closed: faltando qualquer uma, responde "nao_configurado"
 * (a rota devolve 503) e ninguém entra sem a verificação por engano. Fora de
 * produção, sem as chaves, a verificação é dispensada.
 */
export const URL_SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TEMPO_LIMITE_MS = 5_000;

type Env = Record<string, string | undefined>;
export type ResultadoTurnstile = "ok" | "dispensado" | "invalido" | "nao_configurado" | "indisponivel";

export function chaveSiteTurnstile(env: Env = process.env): string | null {
  return env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || null;
}

export function turnstileConfigurado(env: Env = process.env): boolean {
  return !!chaveSiteTurnstile(env) && !!env.TURNSTILE_SECRET_KEY?.trim();
}

/** Falta configurar num ambiente que exige a verificação (produção). */
export function turnstileFaltando(env: Env = process.env): boolean {
  return env.NODE_ENV === "production" && !turnstileConfigurado(env);
}

export async function verificarTurnstile(token: string, ip: string | null, env: Env = process.env): Promise<ResultadoTurnstile> {
  if (turnstileFaltando(env)) return "nao_configurado";
  const segredo = env.TURNSTILE_SECRET_KEY?.trim();
  if (!segredo) return "dispensado"; // só fora de produção
  if (!token) return "invalido";
  try {
    const r = await fetch(URL_SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret: segredo, response: token, ...(ip ? { remoteip: ip } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    if (r.status >= 500) return "indisponivel";
    const j = (await r.json()) as { success?: unknown };
    return j.success === true ? "ok" : "invalido";
  } catch {
    return "indisponivel"; // a rota recusa (503): nunca libera sem conferir
  }
}
