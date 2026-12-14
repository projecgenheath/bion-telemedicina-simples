/* ------------------------------------------------------------------ */
/* Checkout do paciente (Stripe) — regras puras, sem banco e sem SDK.  */
/* Testes: bun src/lib/stripe-checkout-logica.teste.ts                  */
/* ------------------------------------------------------------------ */

import type Stripe from "stripe";
import type { ModoCobranca } from "@/lib/server/stripe";
import { chavePublicaBruta, classeChavePublica, modoStripe } from "@/lib/stripe-modo";

type Env = Record<string, string | undefined>;

/**
 * Minutos que o horário fica reservado para quem está pagando no cartão.
 * Passou disso sem pagamento, o horário volta a ficar livre (job do toque).
 * O checkout embutido expira em `expiracaoReservaSeg()` (31 min), então um
 * pagamento atrasado nunca cai numa reserva já liberada.
 */
export const RESERVA_CONSULTA_MIN = 30;

/**
 * Flag do fluxo Stripe. Desligada: só o gateway simulado (demonstração)
 * confirma; com gateway real configurado, a cobrança responde 503
 * "pagamento_indisponivel" (ver decisaoCobranca). Nunca Pix.
 */
export function stripeAtivo(env: Env = process.env): boolean {
  return env.BION_PAGAMENTO_STRIPE === "true" && !!env.STRIPE_SECRET_KEY?.trim();
}

/** Moeda da cobrança (STRIPE_MOEDA). Padrão BRL; a conta de teste atual é USD. */
export function moedaCheckout(env: Env = process.env): string {
  const m = (env.STRIPE_MOEDA ?? "brl").trim().toLowerCase();
  return /^[a-z]{3}$/.test(m) ? m : "brl";
}

/**
 * Métodos aceitos: SÓ cartão, para sempre. O Stripe proíbe Pix para
 * telemedicina e a decisão do Alisson é cobrar tudo no cartão (consulta,
 * renovação, multa e diferença da remarcação): o app não cobra por Pix.
 */
export function metodosCheckout(): string[] {
  return ["card"];
}

export type ConsultaParaCheckout = {
  id: string;
  pacienteId: string;
  status: string;
  pago: boolean;
  valor: number; // reais (do banco)
  dataInicio: Date;
  tipoAtendimento: string;
  pagamento: { id: string; status: string; gatewayRef: string | null } | null;
};

export type Elegibilidade =
  | { ok: true; valorCentavos: number }
  | { ok: false; status: number; erro: string };

/** Status em que a consulta pode estar "aguardando pagamento" (mesma regra das etiquetas). */
export const STATUS_AGUARDANDO = ["em_espera", "pendente_anamnese", "confirmada"] as const;

export function avaliarElegibilidade(c: ConsultaParaCheckout | null, pacienteId: string, agoraMs = Date.now()): Elegibilidade {
  if (!c) return { ok: false, status: 404, erro: "Consulta não encontrada." };
  if (c.pacienteId !== pacienteId) return { ok: false, status: 403, erro: "Acesso negado." };
  const valorCentavos = Math.round((c.valor ?? 0) * 100);
  if (c.tipoAtendimento === "retorno" && valorCentavos === 0) {
    return { ok: false, status: 409, erro: "Retorno grátis não tem cobrança." };
  }
  if (c.pago || c.pagamento?.status === "confirmado") {
    return { ok: false, status: 409, erro: "Esta consulta já está paga." };
  }
  if (!(STATUS_AGUARDANDO as readonly string[]).includes(c.status)) {
    return { ok: false, status: 409, erro: "Esta consulta não está aguardando pagamento." };
  }
  // Horário já passou: cobrar seria pagar por um atendimento impossível.
  // A mesma trava existe na confirmação (confirmarPagamentoSeMudou).
  if (c.dataInicio.getTime() <= agoraMs) {
    return { ok: false, status: 409, erro: "O horário desta consulta já passou." };
  }
  if (valorCentavos <= 0) return { ok: false, status: 409, erro: "Consulta sem valor a cobrar." };
  // gatewayRef guarda marcadores do app ("espera:<id>", "renovacao:<id>"):
  // essas cobranças pagam pelo pagamentoId (avaliarPagamentoAvulso), não aqui.
  if (c.pagamento?.gatewayRef) {
    return { ok: false, status: 409, erro: "Esta cobrança ainda não pode ser paga por aqui." };
  }
  return { ok: true, valorCentavos };
}

/* ------------- cobranças sem ser a consulta (cartão, Stripe) ------------- */
/*  renovacao: Pagamento SEM consulta, gatewayRef "renovacao:<pedidoId>".     */
/*  espera:    diferença da remarcação da espera do médico, Pagamento da      */
/*             consulta nova com gatewayRef "espera:<esperaId>".              */
/*  multa:     multa da remarcação ≤24 h (RemarcacaoPendente, sem Pagamento). */
/* ------------------------------------------------------------------------- */

export type TipoCobranca = "consulta" | "renovacao" | "espera" | "multa";

/** Tipo da cobrança pelo marcador do Pagamento.gatewayRef. */
export function tipoPorGatewayRef(gatewayRef: string | null | undefined): Exclude<TipoCobranca, "multa"> | null {
  if (!gatewayRef) return "consulta";
  if (gatewayRef.startsWith("renovacao:")) return "renovacao";
  if (gatewayRef.startsWith("espera:")) return "espera";
  return null;
}

export type PagamentoAvulso = {
  id: string;
  status: string;
  valor: number; // reais
  gatewayRef: string | null;
  /** Renovação: o pedido ligado (PedidoRenovacao.pagamentoId). */
  pedidoRenovacao: { pacienteId: string; status: string } | null;
  /** Espera: a consulta nova + a espera (status e reserva). */
  consulta: { pacienteId: string; status: string } | null;
  espera: { status: string; reservaExpiraEmMs: number | null } | null;
};

/** O paciente pode pagar esta cobrança de renovação ou de diferença da espera? */
export function avaliarPagamentoAvulso(p: PagamentoAvulso | null, pacienteId: string, agoraMs = Date.now()): Elegibilidade & { tipo?: "renovacao" | "espera" } {
  if (!p) return { ok: false, status: 404, erro: "Cobrança não encontrada." };
  const tipo = tipoPorGatewayRef(p.gatewayRef);
  if (tipo !== "renovacao" && tipo !== "espera") return { ok: false, status: 409, erro: "Esta cobrança não pode ser paga por aqui." };
  const dono = tipo === "renovacao" ? p.pedidoRenovacao?.pacienteId : p.consulta?.pacienteId;
  if (!dono) return { ok: false, status: 404, erro: "Cobrança não encontrada." };
  if (dono !== pacienteId) return { ok: false, status: 403, erro: "Acesso negado." };
  if (p.status === "confirmado") return { ok: false, status: 409, erro: "Esta cobrança já está paga." };
  if (tipo === "renovacao" && p.pedidoRenovacao?.status !== "aguardando_pagamento") {
    return { ok: false, status: 409, erro: "Este pedido de renovação não está aguardando pagamento." };
  }
  if (tipo === "espera") {
    const e = p.espera;
    if (!e || e.status !== "remarcando" || p.status !== "pendente") {
      return { ok: false, status: 409, erro: "Esta remarcação não está aguardando pagamento." };
    }
    if (e.reservaExpiraEmMs !== null && e.reservaExpiraEmMs <= agoraMs) {
      return { ok: false, status: 409, erro: "A reserva do novo horário venceu. Escolha de novo." };
    }
  }
  const valorCentavos = Math.round((p.valor ?? 0) * 100);
  if (valorCentavos <= 0) return { ok: false, status: 409, erro: "Cobrança sem valor a pagar." };
  return { ok: true, valorCentavos, tipo };
}

export type MultaParaCheckout = {
  id: string;
  status: string;
  multaCentavos: number;
  expiraEmMs: number;
  consulta: { pacienteId: string };
};

/** O paciente pode pagar a multa desta remarcação (reserva vigente)? */
export function avaliarMulta(r: MultaParaCheckout | null, pacienteId: string, agoraMs = Date.now()): Elegibilidade {
  if (!r) return { ok: false, status: 404, erro: "Remarcação não encontrada." };
  if (r.consulta.pacienteId !== pacienteId) return { ok: false, status: 403, erro: "Acesso negado." };
  if (r.status !== "pendente") return { ok: false, status: 409, erro: "Esta remarcação não está aguardando pagamento." };
  if (r.expiraEmMs <= agoraMs) return { ok: false, status: 409, erro: "A reserva do novo horário venceu. Escolha de novo." };
  if (!(r.multaCentavos > 0)) return { ok: false, status: 409, erro: "Remarcação sem multa a pagar." };
  return { ok: true, valorCentavos: r.multaCentavos };
}

/**
 * Como cobrar renovação, multa e diferença da espera (cartão, nunca Pix):
 *  - "stripe":       flag ligada → checkout Stripe;
 *  - "simulado":     flag desligada no gateway simulado (demonstração): o
 *                    servidor confirma na hora, como no agendar;
 *  - "indisponivel": flag desligada com gateway real → 503 pagamento_indisponivel.
 */
export function decisaoCobranca(ativo: boolean, modoGateway: string): "stripe" | "simulado" | "indisponivel" {
  if (ativo) return "stripe";
  return modoGateway === "simulado" ? "simulado" : "indisponivel";
}

export const ERRO_PAGAMENTO_INDISPONIVEL = "Pagamento online indisponível no momento.";

/** Resposta padrão (503) quando o cartão está desligado com gateway real. */
export function respostaIndisponivel() {
  return { corpo: { erro: ERRO_PAGAMENTO_INDISPONIVEL, codigo: "pagamento_indisponivel" }, status: 503 } as const;
}

/**
 * Chave de idempotência por consulta + valor + sessão anterior: dois cliques
 * juntos geram a MESMA sessão; depois que uma expira, a próxima ganha chave nova.
 */
export function chaveIdempotencia(consultaId: string, valorCentavos: number, sessaoAnterior: string | null): string {
  const tentativa = sessaoAnterior ? sessaoAnterior.slice(-12) : "0";
  return `bion-checkout-${consultaId}-${valorCentavos}-${tentativa}`;
}

/* --------------------------- modo de cobrança --------------------------- */
/*  plataforma (padrão, Connect desligado): cobra só na conta da BION, sem    */
/*             divisão; o repasse ao médico é feito fora do Stripe            */
/*             (financeiro.ts). O paciente paga só com cartão.                */
/*  destino:   cobrança na plataforma com transfer_data.destination +         */
/*             on_behalf_of (conta do médico) + application_fee_amount.       */
/*  direta:    cobrança direta na conta do médico (header Stripe-Account) +   */
/*             application_fee_amount; o webhook recebe event.account.        */
/*  STRIPE_MODO_COBRANCA; destino/direta só valem com STRIPE_CONNECT=true.    */
/*  Teste ou live vem só das variáveis (src/lib/stripe-modo.ts); chaves      */
/*  misturadas são recusadas (chavesStripeBloqueadas).                        */
/*   A comissão vem de   */
/*  taxaPlataformaConnectCentavos (financeiro.ts) — nunca calculada aqui.     */
/* ------------------------------------------------------------------------- */

// Modo lido por stripeConnectAtivo() + modoCobrancaStripe() (src/lib/server/stripe.ts, Admin).
export type { ModoCobranca };

/**
 * A trava que recusava toda chave live (exigência de 03/11) saiu em 12/2026,
 * com a conta live BR do Alisson ativada. A cobrança só é recusada quando as
 * chaves estão misturadas: ver chavesStripeBloqueadas em src/lib/stripe-modo.ts.
 */

/**
 * Chave pública do cartão para o formulário dentro do app. Tem de ser do
 * MESMO modo da chave secreta: pk_test_ com sk_test_/rk_test_, pk_live_ com
 * sk_live_/rk_live_ (ver src/lib/stripe-modo.ts). Nunca é a chave secreta.
 * Sem ela (ou com modos misturados), a tela avisa e nada é cobrado — o
 * paciente não vai para outra página.
 */
export function chavePublicaCartao(env: Env = process.env): string | null {
  const k = chavePublicaBruta(env);
  if (!/^pk_(test|live)_[A-Za-z0-9]+$/.test(k)) return null;
  const modo = modoStripe(env);
  if (!modo || classeChavePublica(k) !== modo) return null;
  return k;
}

/** Dados do Connect (só nos modos destino/direta). */
export type DadosConnect = { contaMedico: string; taxaPlataformaCentavos: number };

export type EntradaSessao = {
  /** Consulta cobrada; null na renovação (Pagamento sem consulta) e omitido na multa. */
  consultaId: string | null;
  pacienteId: string;
  /** Pagamento cobrado; null na multa (RemarcacaoPendente, sem Pagamento). */
  pagamentoId: string | null;
  /** Padrão "consulta". */
  tipo?: TipoCobranca;
  /** Só na multa. */
  remarcacaoId?: string | null;
  /** Expiração da sessão (seg. epoch). O Stripe exige 30 min a 24 h. */
  expiraEmSeg?: number | null;
  valorCentavos: number;
  moeda: string;
  /** Vai em `allowed_payment_method_types` (nunca `payment_method_types`). Sempre metodosCheckout(). */
  metodos: string[];
  descricao: string;
  baseUrl: string;
  email?: string | null;
  modo?: ModoCobranca;
  connect?: DadosConnect | null;
  /** Sufixo do descritor na fatura do cartão (STRIPE_DESCRITOR_SUFIXO). */
  descritorSufixo?: string | null;
};

/**
 * STRIPE_DESCRITOR_SUFIXO (padrão "BION"): sufixo do texto na fatura do
 * cartão do paciente. Na cobrança direta o prefixo é o descritor da conta do
 * MÉDICO (definido no onboarding dele) e a fatura mostra "PREFIXO* SUFIXO".
 * "0"/"off"/vazio-explícito = não manda sufixo. Regras do Stripe: só letras
 * latinas, números, espaço e . - ; até 22 caracteres (prefixo + sufixo) e ao
 * menos uma letra; sem < > \ ' " *. Inválido → padrão.
 */
export function descritorSufixo(env: Env = process.env): string | null {
  const bruto = env.STRIPE_DESCRITOR_SUFIXO;
  if (bruto === undefined) return "BION";
  const v = bruto.trim().toUpperCase();
  if (v === "" || v === "0" || v === "OFF") return null;
  if (!/^[A-Z0-9 .\-]{1,22}$/.test(v) || !/[A-Z]/.test(v)) return "BION";
  return v;
}

/** Parâmetros da sessão de Checkout — ÚNICO lugar que monta a cobrança. */
export function parametrosSessao(e: EntradaSessao) {
  const tipo = e.tipo ?? "consulta";
  const metadata: Record<string, string> = {
    ...(e.consultaId ? { consultaId: e.consultaId } : {}),
    pacienteId: e.pacienteId,
    ...(e.pagamentoId ? { pagamentoId: e.pagamentoId } : {}),
    ...(tipo !== "consulta" ? { tipo } : {}),
    ...(e.remarcacaoId ? { remarcacaoId: e.remarcacaoId } : {}),
  };
  const base = e.baseUrl.replace(/\/$/, "");
  const q = e.consultaId ? `consulta=${encodeURIComponent(e.consultaId)}` : `tipo=${tipo}`;
  return {
    mode: "payment" as const,
    // API 2026-09-30.endive (stripe-node 23): `payment_method_types` virou
    // erro 400 na criação da sessão. `allowed_payment_method_types` filtra os
    // métodos ativos no Dashboard (da BION, ou do médico na cobrança direta /
    // on_behalf_of) e só deixa passar o que está aqui: cartão. Sem Pix.
    allowed_payment_method_types: e.metodos,
    client_reference_id: referenciaCliente(e),
    metadata,
    ...(e.expiraEmSeg ? { expires_at: e.expiraEmSeg } : {}),
    ...(e.email ? { customer_email: e.email } : {}),
    line_items: [
      {
        quantity: 1,
        price_data: { currency: e.moeda, unit_amount: e.valorCentavos, product_data: { name: e.descricao } },
      },
    ],
    payment_intent_data: { metadata, ...divisaoConnect(e), ...(e.descritorSufixo ? { statement_descriptor_suffix: e.descritorSufixo } : {}) },
    // Formulário na própria tela da BION. Cartão comum não troca de página
    // (if_required). success_url/cancel_url não existem neste modo.
    ui_mode: "embedded_page",
    // A marca e o visual do formulário são da BION, não o nome padrão da
    // conta ("bion-telem"): o Stripe usa isto no topo do checkout embutido.
    branding_settings: {
      display_name: "BION",
      background_color: "#ffffff",
      button_color: "#2f62c4",
      border_style: "rounded",
    },
    custom_text: {
      submit: {
        message: "Pagamento processado pelo Stripe. A BION não vê os dados do seu cartão.",
      },
    },
    redirect_on_completion: "if_required",
    return_url: `${base}/pagamento/sucesso?${q}&session_id={CHECKOUT_SESSION_ID}`,
  } satisfies Stripe.Checkout.SessionCreateParams; // parâmetro removido pelo Stripe = erro no tsc
}

/** client_reference_id: a consulta; renovação "pagamento:<id>"; multa "multa:<id>". */
export function referenciaCliente(e: Pick<EntradaSessao, "consultaId" | "pagamentoId" | "tipo" | "remarcacaoId">): string {
  if (e.tipo === "multa") return `multa:${e.remarcacaoId ?? ""}`;
  if (e.consultaId) return e.consultaId;
  return `pagamento:${e.pagamentoId ?? ""}`;
}

/**
 * O Pagamento achado é o da sessão? Confere o client_reference_id.
 * Referência vazia NÃO confere: quem cobra na própria conta Stripe pode
 * omitir esse campo. Sem ela, a confirmação só vale pelo id da sessão
 * que a BION gravou (podeConfirmarPelaSessao).
 */
export function referenciaConfere(ref: string | null | undefined, p: { id: string; consultaId: string | null }): boolean {
  const r = ref?.trim();
  if (!r) return false;
  return p.consultaId ? r === p.consultaId : r === `pagamento:${p.id}`;
}

/**
 * A sessão do aviso é a que a BION abriu? O id (cs_…) só existe no banco
 * depois do nosso checkout. Uma sessão criada na conta do médico, mesmo
 * com o mesmo valor e o id interno da cobrança, não passa.
 */
export function podeConfirmarPelaSessao(sessaoId: string | null | undefined, idGravado: string | null | undefined): boolean {
  const id = sessaoId?.trim();
  const gravado = idGravado?.trim();
  return !!id && !!gravado && id === gravado;
}

/** Remarcação com multa da sessão (metadata.tipo "multa"), ou null. */
export function multaDaSessao(metadata: Record<string, string> | null | undefined): string | null {
  return metadata?.tipo === "multa" && metadata.remarcacaoId ? metadata.remarcacaoId : null;
}

/** gatewayRef da RemarcacaoPendente com a sessão aberta da multa ("stripe_cs:<id>"). */
export const PREFIXO_SESSAO_MULTA = "stripe_cs:";
export function sessaoDaMulta(gatewayRef: string | null | undefined): string | null {
  return gatewayRef?.startsWith(PREFIXO_SESSAO_MULTA) ? gatewayRef.slice(PREFIXO_SESSAO_MULTA.length) || null : null;
}

/** Expiração da sessão para reservas curtas: o mínimo do Stripe (30 min + folga). */
export function expiracaoReservaSeg(agoraMs = Date.now()): number {
  return Math.floor(agoraMs / 1000) + 31 * 60;
}

/** Campos de divisão do PaymentIntent conforme o modo. */
export function divisaoConnect(e: Pick<EntradaSessao, "modo" | "connect" | "valorCentavos">) {
  const modo = e.modo ?? "plataforma";
  if (modo === "plataforma") return {};
  const c = e.connect;
  if (!c?.contaMedico?.startsWith("acct_")) throw new Error(`Modo ${modo} exige a conta Stripe do médico.`);
  const taxa = Math.round(c.taxaPlataformaCentavos);
  if (!Number.isInteger(taxa) || taxa < 0 || taxa > e.valorCentavos) throw new Error("Comissão da plataforma inválida.");
  if (modo === "destino") {
    return { application_fee_amount: taxa, on_behalf_of: c.contaMedico, transfer_data: { destination: c.contaMedico } };
  }
  return { application_fee_amount: taxa }; // direta: a conta vai no header Stripe-Account
}

/** Opções da requisição (header Stripe-Account só na cobrança direta). */
export function opcoesRequisicao(e: Pick<EntradaSessao, "modo" | "connect">): { stripeAccount?: string } {
  return e.modo === "direta" && e.connect ? { stripeAccount: e.connect.contaMedico } : {};
}

/**
 * Sessão salva ainda serve? Aberta, mesmo valor, com folga, e com o segredo
 * do formulário embutido. Sessão antiga que só tem página externa não serve:
 * reaproveitar ela mandaria o paciente para fora do app.
 */
export function sessaoReaproveitavel(
  s: { status: string | null; valorCentavos: number | null; expiraEmSeg: number; clientSecret: string | null } | null,
  valorCentavos: number,
  agoraSeg = Math.floor(Date.now() / 1000),
): boolean {
  return !!s && s.status === "open" && s.valorCentavos === valorCentavos && !!s.clientSecret && s.expiraEmSeg - 120 > agoraSeg;
}

/* ----------------------------- webhook ----------------------------- */

export type AcaoWebhook = "confirmar" | "falhar" | "expirar" | "aguardar" | "reembolso" | "taxa" | "ignorar" | "disputa";

/** O que fazer com cada evento do Stripe. */
export function acaoDoEvento(tipo: string, paymentStatus?: string | null): AcaoWebhook {
  switch (tipo) {
    case "checkout.session.completed":
      // Método assíncrono: completed chega "unpaid" e o pagamento vem no
      // async_payment_succeeded. Cartão chega "paid" (o app só aceita cartão).
      return paymentStatus === "paid" ? "confirmar" : "aguardar";
    case "checkout.session.async_payment_succeeded":
      return "confirmar";
    case "checkout.session.async_payment_failed":
      return "falhar";
    case "checkout.session.expired":
      return "expirar";
    case "charge.updated":
      return "taxa"; // balance_transaction chegou depois: preenche stripeTaxaCentavos
    case "refund.created":
    case "charge.refunded":
    case "refund.updated":
    case "refund.failed":
      return "reembolso";
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed":
    case "charge.dispute.funds_withdrawn":
    case "charge.dispute.funds_reinstated":
      return "disputa"; // chargeback (Admin, src/lib/server/chargeback.ts)
    default:
      return "ignorar";
  }
}

/** A moeda paga é a moeda configurada da cobrança? */
export function moedaConfere(paga: string | null | undefined, esperada: string): boolean {
  return !!paga && paga.toLowerCase() === esperada.toLowerCase();
}

/** O valor pago bate com o valor do banco? */
export function valorConfere(pagoCentavos: number | null | undefined, bancoReais: number): boolean {
  return pagoCentavos === Math.round(bancoReais * 100);
}

/* ------ Reversão da transferência no reembolso (modelo 21/11, 20261127b) ------ */

/**
 * Parte do reembolso que consome a multa RETIDA no cancelamento ≤ 24 h.
 * O reembolso automático do cancelamento devolve só a parte do paciente
 * (valor − multa): essa parte não toca a metade do médico (regra 7), que
 * nasceu da multa. Só o que passa da parte do paciente consome a multa.
 */
export function parteReembolsoSobreMulta(params: {
  valorReembolsoCentavos: number;
  valorBaseCentavos: number;
  multaCentavos: number;
}): number {
  const multa = Math.max(0, Math.floor(params.multaCentavos));
  const partePaciente = Math.max(0, Math.floor(params.valorBaseCentavos) - multa);
  return Math.min(multa, Math.max(0, Math.floor(params.valorReembolsoCentavos) - partePaciente));
}

/**
 * Reversão proporcional da TransferenciaMedico: a fração reembolsada da base
 * (pagamento inteiro, ou a multa na remarcação) volta do líquido do médico,
 * limitada ao que ainda não foi revertido em reembolsos anteriores. Centavos
 * inteiros, arredondando para baixo; nada negativo.
 */
export function valorReversaoProporcional(params: {
  liquidoCentavos: number;
  valorReembolsoCentavos: number;
  valorBaseCentavos: number;
  jaRevertidoCentavos?: number;
}): number {
  const liquido = Math.max(0, Math.floor(params.liquidoCentavos));
  const base = Math.max(0, Math.floor(params.valorBaseCentavos));
  const valor = Math.max(0, Math.floor(params.valorReembolsoCentavos));
  const ja = Math.max(0, Math.floor(params.jaRevertidoCentavos ?? 0));
  if (liquido <= 0 || base <= 0 || valor <= 0) return 0;
  const proporcional = Math.floor((liquido * Math.min(valor, base)) / base);
  return Math.max(0, Math.min(proporcional, liquido - ja));
}
