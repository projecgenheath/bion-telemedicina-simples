/* Chamadas do navegador para o checkout Stripe (sem chave, sem valor: o servidor decide). */

/*
 * Cache da flag "checkout Stripe ligado": só guarda RESPOSTA do servidor
 * (por TTL_ATIVO_MS). Falha de rede/HTTP NÃO é cacheada — antes, um único
 * GET falho fixava `false` na sessão inteira e TODOS os botões de pagar
 * sumiam até recarregar o app. Com falha, devolve `false` só para aquela
 * chamada e a próxima montagem de botão tenta de novo.
 */
const TTL_ATIVO_MS = 30_000;

/** ligado / desligado vêm da resposta do servidor. incerto = rede ou HTTP
 *  falhou: não cacheia e não afirma que o cartão está desligado. */
export type SituacaoCheckout = "ligado" | "desligado" | "incerto";

let ativoCache: { valor: "ligado" | "desligado"; ate: number } | null = null;
let ativoEmVoo: Promise<SituacaoCheckout> | null = null;

/** O checkout Stripe está ligado, desligado de propósito, ou a consulta falhou? */
export function situacaoCheckoutStripe(): Promise<SituacaoCheckout> {
  if (ativoCache && Date.now() < ativoCache.ate) return Promise.resolve(ativoCache.valor);
  if (ativoEmVoo) return ativoEmVoo;
  ativoEmVoo = (async () => {
    try {
      const r = await fetch("/api/pagamentos/stripe/checkout", { cache: "no-store" });
      if (!r.ok) return "incerto"; // 5xx/rede: transitório — não cacheia
      const j = (await r.json()) as { ativo?: boolean };
      const valor = j.ativo === true ? "ligado" : "desligado";
      ativoCache = { valor, ate: Date.now() + TTL_ATIVO_MS };
      return valor;
    } catch {
      return "incerto"; // sem conexão: transitório — não cacheia
    } finally {
      ativoEmVoo = null;
    }
  })();
  return ativoEmVoo;
}

/** O checkout Stripe está ligado neste ambiente? (flag do servidor) */
export function checkoutStripeAtivo(): Promise<boolean> {
  return situacaoCheckoutStripe().then((s) => s === "ligado");
}

/**
 * O que pagar: a consulta, uma cobrança avulsa (renovação de receita ou
 * diferença da espera do médico, pelo pagamentoId) ou a multa da remarcação.
 */
export type AlvoCheckout = { consultaId: string } | { pagamentoId: string } | { remarcacaoId: string };

/** Resumo do que está sendo pago, para o cartão mostrar sem outra chamada. */
export type ResumoCobranca = {
  titulo: string;
  valorCentavos: number;
  quando: string | null;
  reservaExpiraEm: string | null;
};

/** O que a tela precisa para montar o cartão aqui. Não há endereço de outra página. */
export type SessaoNoApp = {
  clientSecret?: string;
  chavePublica?: string;
  conta?: string;
  resumo?: ResumoCobranca;
  erro?: string;
  /** Código do erro do servidor (ex.: ACEITE_TERMOS_PENDENTE). */
  codigo?: string;
};

/** Resumo vindo do servidor, já validado campo a campo. */
function resumoDoServidor(v: unknown): ResumoCobranca | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  const titulo = typeof r.titulo === "string" ? r.titulo.trim().slice(0, 200) : "";
  const valor = typeof r.valorCentavos === "number" && Number.isInteger(r.valorCentavos) && r.valorCentavos > 0 ? r.valorCentavos : 0;
  if (!titulo || !valor) return undefined;
  const quando = typeof r.quando === "string" && Number.isFinite(Date.parse(r.quando)) ? r.quando : null;
  const reserva = typeof r.reservaExpiraEm === "string" && Number.isFinite(Date.parse(r.reservaExpiraEm)) ? r.reservaExpiraEm : null;
  return { titulo, valorCentavos: valor, quando, reservaExpiraEm: reserva };
}

/** Segredo da sessão embutida (cs_test_… ou cs_live_…). Nunca a chave da API. */
function segredoDeSessao(v: unknown): v is string {
  return typeof v === "string" && /^cs_(test|live)_/.test(v) && v.includes("_secret_") && !v.includes("sk_") && v.length < 500;
}

/** Chave pública pk_test_ ou pk_live_. */
function chavePublicaCliente(v: unknown): v is string {
  return typeof v === "string" && /^pk_(test|live)_[A-Za-z0-9]+$/.test(v);
}

/** Sessão e chave pública do mesmo modo (cs_live_ só com pk_live_). */
export function mesmoModoSessaoChave(segredo: string, chave: string): boolean {
  return segredo.startsWith("cs_live_") === chave.startsWith("pk_live_");
}

/** Abre (ou reaproveita) a sessão embutida. Só cartão. Não devolve URL. */
export async function abrirCheckoutStripe(alvo: string | AlvoCheckout): Promise<SessaoNoApp> {
  try {
    const corpo: AlvoCheckout = typeof alvo === "string" ? { consultaId: alvo } : alvo;
    const r = await fetch("/api/pagamentos/stripe/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const j = (await r.json().catch(() => ({}))) as {
      clientSecret?: unknown;
      chavePublica?: unknown;
      conta?: unknown;
      resumo?: unknown;
      erro?: unknown;
      codigo?: unknown;
    };
    const erro = typeof j.erro === "string" ? j.erro : "Não foi possível abrir o pagamento.";
    const codigo = typeof j.codigo === "string" ? j.codigo : undefined;
    if (!r.ok || !segredoDeSessao(j.clientSecret) || !chavePublicaCliente(j.chavePublica)) return codigo ? { erro, codigo } : { erro };
    if (!mesmoModoSessaoChave(j.clientSecret, j.chavePublica)) return { erro: "Não foi possível abrir o pagamento." };
    const conta = typeof j.conta === "string" && /^acct_[A-Za-z0-9]+$/.test(j.conta) ? j.conta : undefined;
    return { clientSecret: j.clientSecret, chavePublica: j.chavePublica, conta, resumo: resumoDoServidor(j.resumo) };
  } catch {
    return { erro: "Sem conexão. Tente de novo." };
  }
}

/** Status da consulta para as telas de retorno (só leitura). */
export type StatusPagamento = {
  status: string;
  pago: boolean;
  pagamentoId?: string;
  valor?: number;
};

export async function lerStatusPagamento(consultaId: string): Promise<StatusPagamento | null> {
  try {
    const r = await fetch(`/api/pagamentos/stripe/checkout?consultaId=${encodeURIComponent(consultaId)}`, { cache: "no-store" });
    if (!r.ok) return null;
    const j = (await r.json()) as {
      status?: unknown;
      pago?: unknown;
      pagamento?: { id?: unknown; valor?: unknown } | null;
    };
    if (typeof j.status !== "string") return null;
    const pago = j.pagamento;
    const id = pago && typeof pago.id === "string" ? pago.id : undefined;
    const valor = pago && typeof pago.valor === "number" && Number.isFinite(pago.valor) ? pago.valor : undefined;
    return { status: j.status, pago: j.pago === true, ...(id ? { pagamentoId: id } : {}), ...(valor != null ? { valor } : {}) };
  } catch {
    return null;
  }
}
