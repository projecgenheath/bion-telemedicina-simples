/**
 * API de Conversões da Meta (server-side).
 *
 * Envia eventos que o navegador não consegue garantir: cadastro concluído e
 * compra confirmada pelo webhook do Stripe. Funciona mesmo com bloqueador de
 * anúncio e fecha a atribuição com o mesmo `event_id` do evento do navegador
 * (a Meta descarta a duplicata).
 *
 * Privacidade: e-mail/telefone/nome vão em SHA-256; nada de CPF, dado de
 * saúde ou especialidade da consulta. Sem consentimento de medição, nada é
 * enviado (quem chama confere antes). Sem META_PIXEL_ID/META_CAPI_TOKEN a
 * função é um no-op silencioso — o app nunca depende dela.
 */

import { createHash } from "node:crypto";

export const META_API_VERSAO = "v21.0";

export type ConfigMeta = { pixelId: string; token: string; testEventCode: string | null };

/** Configuração válida (pixel + token) ou null. Nunca lança. */
export function configMeta(): ConfigMeta | null {
  const pixelId = (process.env.META_PIXEL_ID || process.env.NEXT_PUBLIC_META_PIXEL_ID || "").trim();
  const token = (process.env.META_CAPI_TOKEN || "").trim();
  if (!/^\d{6,20}$/.test(pixelId) || !token) return null;
  return {
    pixelId,
    token,
    testEventCode: (process.env.META_TEST_EVENT_CODE || "").trim() || null,
  };
}

export function metaCapiConfigurada(): boolean {
  return configMeta() !== null;
}

/** E-mail da Meta: minúsculo, sem espaço. */
export function normalizarEmailMeta(valor: string | null | undefined): string | null {
  const v = (valor || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

/**
 * Telefone da Meta: só dígitos, com código do país. Um número brasileiro
 * (DDD + 8/9 dígitos) ganha o 55 na frente; um já internacional fica como está.
 */
export function normalizarTelefoneMeta(valor: string | null | undefined): string | null {
  const digitos = (valor || "").replace(/\D/g, "");
  if (digitos.length < 10 || digitos.length > 15) return null;
  if (digitos.length <= 11 && !digitos.startsWith("55")) return `55${digitos}`;
  return digitos;
}

/** SHA-256 em hexadecimal (como a Meta exige); vazio vira null. */
export function hashMeta(valor: string | null | undefined): string | null {
  const v = (valor || "").trim();
  if (!v) return null;
  return createHash("sha256").update(v).digest("hex");
}

export type DadosUsuarioMeta = {
  em?: string | null;
  ph?: string | null;
  external_id?: string | null;
  client_ip_address?: string | null;
  client_user_agent?: string | null;
  fbc?: string | null;
  fbp?: string | null;
};

/** Monta o user_data com hash só do que existe. */
export function dadosDoUsuarioMeta(entrada: {
  email?: string | null;
  telefone?: string | null;
  usuarioId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  fbc?: string | null;
  fbp?: string | null;
}): DadosUsuarioMeta {
  const dados: DadosUsuarioMeta = {};
  const em = hashMeta(normalizarEmailMeta(entrada.email));
  if (em) dados.em = em;
  const ph = hashMeta(normalizarTelefoneMeta(entrada.telefone));
  if (ph) dados.ph = ph;
  const id = hashMeta(entrada.usuarioId);
  if (id) dados.external_id = id;
  if (entrada.ip) dados.client_ip_address = entrada.ip;
  if (entrada.userAgent) dados.client_user_agent = entrada.userAgent.slice(0, 500);
  if (entrada.fbc) dados.fbc = entrada.fbc;
  if (entrada.fbp) dados.fbp = entrada.fbp;
  return dados;
}

/** `fb.1.<epoch ms>.<fbclid>` — o formato que a Meta espera no campo fbc. */
export function fbcDeFbclid(
  fbclid: string | null | undefined,
  em: number | Date | null | undefined,
): string | null {
  const id = (fbclid || "").trim();
  if (!id) return null;
  const ms = em instanceof Date ? em.getTime() : typeof em === "number" ? em : Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return `fb.1.${Math.floor(ms)}.${id.slice(0, 400)}`;
}

export type EventoMeta = {
  nome: string;
  eventId: string;
  /** epoch ms; o padrão é agora. */
  em?: number;
  /** Dólares/reais do evento, quando houver. */
  valor?: number | null;
  moeda?: string | null;
  /** Rótulo genérico — NUNCA especialidade, sintoma ou dado de saúde. */
  conteudo?: string | null;
  urlOrigem?: string | null;
  usuario: DadosUsuarioMeta;
};

type RespostaMeta = { events_received?: number; error?: { message?: string; code?: number } };

/**
 * POST /{pixel}/events. Nunca lança: falha de anúncio não pode quebrar
 * cadastro, pagamento nem webhook.
 */
export async function enviarEventoMeta(evento: EventoMeta): Promise<boolean> {
  const cfg = configMeta();
  if (!cfg) return false;
  const em = typeof evento.em === "number" && Number.isFinite(evento.em) ? evento.em : Date.now();
  const corpo: Record<string, unknown> = {
    data: [
      {
        event_name: evento.nome,
        event_time: Math.floor(em / 1000),
        event_id: evento.eventId,
        action_source: "website",
        ...(evento.urlOrigem ? { event_source_url: evento.urlOrigem } : {}),
        user_data: evento.usuario,
        ...(evento.valor != null || evento.conteudo
          ? {
              custom_data: {
                ...(evento.valor != null ? { value: Number(evento.valor.toFixed(2)) } : {}),
                ...(evento.moeda ? { currency: evento.moeda.toUpperCase() } : {}),
                ...(evento.conteudo ? { content_name: evento.conteudo } : {}),
              },
            }
          : {}),
      },
    ],
    ...(cfg.testEventCode ? { test_event_code: cfg.testEventCode } : {}),
  };

  try {
    const url = `https://graph.facebook.com/${META_API_VERSAO}/${encodeURIComponent(cfg.pixelId)}/events?access_token=${encodeURIComponent(cfg.token)}`;
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(6000),
    });
    const json = (await r.json().catch(() => ({}))) as RespostaMeta;
    if (!r.ok || json.error) {
      console.warn(
        `[meta-capi] ${evento.nome} recusado (${r.status}): ${json.error?.message ?? "sem detalhe"}`,
      );
      return false;
    }
    return true;
  } catch (erro) {
    console.warn(`[meta-capi] ${evento.nome} não enviado:`, erro instanceof Error ? erro.message : erro);
    return false;
  }
}

/** ID de evento estável vindo do cliente (evita injeção no payload). */
export function idEventoMetaValido(valor: unknown): string | null {
  return typeof valor === "string" && /^[A-Za-z0-9_.:-]{8,80}$/.test(valor) ? valor : null;
}