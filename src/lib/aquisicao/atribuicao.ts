/**
 * Atribuição de aquisição (de onde veio o paciente).
 *
 * Guarda o PRIMEIRO toque e o ÚLTIMO toque com sinal de campanha no
 * armazenamento local do navegador. Nada aqui é enviado a terceiros: o
 * conteúdo é gravado no cadastro e serve para o relatório de aquisição do
 * admin. Só roda depois do consentimento de medição (ver consentimento.ts).
 *
 * Regras:
 * - primeiro toque vale 180 dias; último toque vale 90 dias;
 * - visita direta posterior NÃO apaga o último clique de anúncio;
 * - valores são normalizados (sem controle, sem espaço sobrando, tamanho
 *   limitado) e nunca incluem dado de saúde.
 */

export const CHAVE_ORIGEM = "bion-origem";
export const VERSAO_ORIGEM = 1;
export const DIAS_PRIMEIRO_TOQUE = 180;
export const DIAS_ULTIMO_TOQUE = 90;
const DIA = 86_400_000;
const LIMITE_TEXTO = 200;
const LIMITE_CLICK_ID = 400;

export type Toque = {
  /** Momento do toque (epoch ms). */
  em: number;
  /** Caminho da página em que o toque aconteceu (sem domínio). */
  landing: string;
  /** Página externa de onde veio (host + caminho), ou null. */
  referrer: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  fbclid: string | null;
  gclid: string | null;
  ttclid: string | null;
};

export type Origem = {
  versao: number;
  primeiro: Toque;
  ultimo: Toque;
};

/** Limpa um texto vindo da URL: sem controle, sem espaço duplicado, curto. */
export function textoLimpo(valor: unknown, limite = LIMITE_TEXTO): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limite);
  return limpo || null;
}

/** Só o host (sem www.) de uma URL de referência; null se não der para ler. */
export function hostDoReferrer(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  try {
    const u = new URL(referrer);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return textoLimpo(u.hostname.replace(/^www\./i, ""), 120);
  } catch {
    return null;
  }
}

/** O toque tem algum sinal de campanha (UTM ou click id)? */
export function toqueComSinal(t: Toque): boolean {
  return Boolean(
    t.utmSource || t.utmMedium || t.utmCampaign || t.fbclid || t.gclid || t.ttclid,
  );
}

/**
 * Lê os parâmetros de campanha de uma URL. Devolve null só quando a URL é
 * inválida. `referrer` só conta quando é de outro domínio (tráfego de site
 * externo); navegação interna não vira origem.
 */
export function toqueDaUrl(
  href: string,
  referrer?: string | null,
  agora = Date.now(),
): Toque | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const q = url.searchParams;
  const externo =
    referrer && !mesmoHost(referrer, url.href) ? enderecoDoReferrer(referrer) : null;

  return {
    em: Number.isFinite(agora) ? agora : Date.now(),
    landing: textoLimpo(`${url.pathname}${url.search}`) ?? "/",
    referrer: externo,
    utmSource: textoLimpo(q.get("utm_source")),
    utmMedium: textoLimpo(q.get("utm_medium")),
    utmCampaign: textoLimpo(q.get("utm_campaign")),
    utmContent: textoLimpo(q.get("utm_content")),
    utmTerm: textoLimpo(q.get("utm_term")),
    fbclid: textoLimpo(q.get("fbclid"), LIMITE_CLICK_ID),
    gclid: textoLimpo(q.get("gclid"), LIMITE_CLICK_ID),
    ttclid: textoLimpo(q.get("ttclid"), LIMITE_CLICK_ID),
  };
}

function mesmoHost(a: string, b: string): boolean {
  const hostA = hostDoReferrer(a);
  const hostB = hostDoReferrer(b);
  return Boolean(hostA && hostB && hostA === hostB);
}

/** Host + caminho, sem query (a query pode ter dado pessoal). */
function enderecoDoReferrer(referrer: string): string | null {
  try {
    const u = new URL(referrer);
    return textoLimpo(`${u.hostname.replace(/^www\./i, "")}${u.pathname}`, LIMITE_TEXTO);
  } catch {
    return null;
  }
}

/** Valida um toque vindo do cliente (sempre desconfie do corpo da requisição). */
export function normalizarToque(valor: unknown, agora = Date.now()): Toque | null {
  if (!valor || typeof valor !== "object") return null;
  const v = valor as Record<string, unknown>;
  const em = typeof v.em === "number" && Number.isFinite(v.em) ? v.em : NaN;
  const landing = textoLimpo(v.landing);
  if (!landing) return null;
  // Relógio do cliente pode estar errado: aceita até 1 dia no futuro e não
  // aceita data anterior a 2020.
  const emOk = Number.isFinite(em) && em > 1_577_836_800_000 && em < agora + DIA ? em : agora;
  return {
    em: emOk,
    landing,
    referrer: textoLimpo(v.referrer) ?? null,
    utmSource: textoLimpo(v.utmSource),
    utmMedium: textoLimpo(v.utmMedium),
    utmCampaign: textoLimpo(v.utmCampaign),
    utmContent: textoLimpo(v.utmContent),
    utmTerm: textoLimpo(v.utmTerm),
    fbclid: textoLimpo(v.fbclid, LIMITE_CLICK_ID),
    gclid: textoLimpo(v.gclid, LIMITE_CLICK_ID),
    ttclid: textoLimpo(v.ttclid, LIMITE_CLICK_ID),
  };
}

/** Valida a origem completa enviada no cadastro. Inválida = null (nunca quebra o cadastro). */
export function normalizarOrigem(valor: unknown, agora = Date.now()): Origem | null {
  if (!valor || typeof valor !== "object") return null;
  const v = valor as Record<string, unknown>;
  const primeiro = normalizarToque(v.primeiro, agora);
  const ultimo = normalizarToque(v.ultimo, agora);
  if (!primeiro) return null;
  return { versao: VERSAO_ORIGEM, primeiro, ultimo: ultimo ?? primeiro };
}

/**
 * Junta a origem salva com o toque atual.
 * - primeiro toque é preservado (até 180 dias);
 * - o último toque só é trocado por outro com sinal de campanha, para uma
 *   visita direta depois do anúncio não apagar o clique;
 * - o último toque expira em 90 dias.
 */
export function mesclarOrigem(
  atual: Origem | null,
  novo: Toque,
  agora = Date.now(),
): Origem {
  if (!atual || agora - atual.primeiro.em > DIAS_PRIMEIRO_TOQUE * DIA) {
    return { versao: VERSAO_ORIGEM, primeiro: novo, ultimo: novo };
  }
  const ultimoVencido = agora - atual.ultimo.em > DIAS_ULTIMO_TOQUE * DIA;
  if (ultimoVencido) {
    return { versao: VERSAO_ORIGEM, primeiro: atual.primeiro, ultimo: novo };
  }
  if (!toqueComSinal(novo) && toqueComSinal(atual.ultimo)) {
    return { versao: VERSAO_ORIGEM, primeiro: atual.primeiro, ultimo: atual.ultimo };
  }
  return { versao: VERSAO_ORIGEM, primeiro: atual.primeiro, ultimo: novo };
}

/**
 * Toque que representa a aquisição: o último clique de campanha; sem clique,
 * o primeiro toque; sem campanha nenhuma, o último toque (direto/orgânico).
 */
export function toqueAtribuido(origem: Origem): Toque {
  if (toqueComSinal(origem.ultimo)) return origem.ultimo;
  if (toqueComSinal(origem.primeiro)) return origem.primeiro;
  return origem.ultimo;
}

/** Campos achatados gravados no banco e usados no relatório. */
export type ResumoOrigem = {
  origem: string;
  midia: string | null;
  campanha: string | null;
  conteudo: string | null;
  termo: string | null;
  fbclid: string | null;
  gclid: string | null;
  ttclid: string | null;
  landing: string;
  referrer: string | null;
  primeiroEm: Date;
  ultimoEm: Date;
};

/** "meta / cpc / captacao-dez" → campos do relatório; sem UTM usa o referrer. */
export function resumirOrigem(origem: Origem): ResumoOrigem {
  const t = toqueAtribuido(origem);
  // O referrer é guardado como "host/caminho" (sem esquema); o host é o
  // primeiro segmento.
  const doReferrer = t.referrer ? textoLimpo(t.referrer.split("/")[0], 120) : null;
  return {
    origem: t.utmSource ?? doReferrer ?? "direto",
    midia: t.utmMedium,
    campanha: t.utmCampaign,
    conteudo: t.utmContent,
    termo: t.utmTerm,
    fbclid: t.fbclid,
    gclid: t.gclid,
    ttclid: t.ttclid,
    landing: t.landing,
    referrer: t.referrer,
    primeiroEm: new Date(origem.primeiro.em),
    ultimoEm: new Date(origem.ultimo.em),
  };
}

/* ------------------------------------------------------------------ */
/* Armazenamento no navegador (só chamado depois do consentimento)     */
/* ------------------------------------------------------------------ */

function armazenamento(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Lê a origem salva; JSON inválido é descartado. */
export function lerOrigem(): Origem | null {
  const s = armazenamento();
  if (!s) return null;
  try {
    const bruto = s.getItem(CHAVE_ORIGEM);
    if (!bruto) return null;
    const v = JSON.parse(bruto) as Record<string, unknown>;
    const primeiro = normalizarToque(v.primeiro);
    const ultimo = normalizarToque(v.ultimo);
    if (!primeiro) return null;
    return { versao: VERSAO_ORIGEM, primeiro, ultimo: ultimo ?? primeiro };
  } catch {
    return null;
  }
}

export function salvarOrigem(origem: Origem): void {
  const s = armazenamento();
  if (!s) return;
  try {
    s.setItem(CHAVE_ORIGEM, JSON.stringify(origem));
  } catch {
    /* storage cheio/bloqueado: seguir sem atribuição */
  }
}

export function limparOrigem(): void {
  const s = armazenamento();
  if (!s) return;
  try {
    s.removeItem(CHAVE_ORIGEM);
  } catch {
    /* nada a fazer */
  }
}

/** Captura o toque atual e devolve a origem resultante. */
export function capturarOrigem(
  href: string,
  referrer: string | null | undefined,
  agora = Date.now(),
): Origem | null {
  const novo = toqueDaUrl(href, referrer, agora);
  if (!novo) return null;
  const origem = mesclarOrigem(lerOrigem(), novo, agora);
  salvarOrigem(origem);
  return origem;
}

/** Corpo enviado no cadastro (o servidor valida tudo de novo). */
export function origemParaCorpo(origem: Origem | null): Record<string, unknown> | null {
  if (!origem) return null;
  return { versao: origem.versao, primeiro: origem.primeiro, ultimo: origem.ultimo };
}