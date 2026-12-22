import { gravarContaMedicoDaCobranca } from "@/lib/server/marca-cobranca-direta";
import type { NextRequest } from "next/server";
import type Stripe from "stripe";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { quandoClinica } from "@/lib/server/fuso";
import { confirmarPagamentoSeMudou, falharPagamento } from "@/lib/server/pagamentos";
import { avisarPacienteEspera, confirmarRemarcacaoEspera } from "@/lib/server/espera-medico";
import { aprovarMultaRemarcacao, falharMultaRemarcacao, registrarTaxaGateway } from "@/lib/server/financeiro";
import { cancelarRenovacaoPagamentoFalhou, confirmarPagamentoRenovacao } from "@/lib/server/renovacao-pagamento";
import { gatewayCheckout } from "@/lib/server/gateway-pagamento";
import { estornarComissaoPorDisputa, estornarComissaoPorReembolsoStripe } from "@/lib/server/captador-comissoes";
import { cobrarTaxasChargebackPlataforma, devolverFeeChargeback, registrarDisputaStripe, transferirFalhaBion } from "@/lib/server/chargeback";
import { liberarEvento, reivindicarEvento, registrarEventoReembolsoStripe, stripe } from "@/lib/server/stripe";
import { chavesStripeBloqueadas, eventoDoModoCerto } from "@/lib/stripe-modo";
import { acaoDoEvento, moedaCheckout, moedaConfere, multaDaSessao, podeConfirmarPelaSessao, referenciaConfere, sessaoDaMulta, valorConfere } from "@/lib/stripe-checkout-logica";
import { enviarCompraMeta } from "@/lib/server/meta-conversoes";
import { enviarCompraGoogle } from "@/lib/server/google-conversoes";

/**
 * Webhook do Stripe (checkout do paciente).
 *
 * - Assinatura conferida sobre o corpo BRUTO com STRIPE_WEBHOOK_SECRET ou
 *   STRIPE_WEBHOOK_SECRET_CONNECT (endpoint Connect /api/stripe/webhook-connect, modo "direta").
 * - Idempotente pelo id do evento: reserva a linha StripeEvento ANTES de
 *   processar (reivindicarEvento; repetido → 200; falha → liberarEvento e 500). As
 *   funções de pagamento já são idempotentes (reentrega não duplica nada).
 * - Confirma pela MESMA função do fluxo atual (confirmarPagamento), então a
 *   consulta fica paga + confirmada exatamente como no webhook HMAC antigo.
 * - Aceita eventos do Connect (cobrança direta): `event.account` é a conta do
 *   médico e é usada para ler o PaymentIntent/taxa nessa conta.
 * - Além da consulta, confirma (cartão) a renovação de receita (Pagamento sem
 *   consulta → confirmarPagamentoRenovacao), a diferença da espera do médico
 *   (gatewayRef "espera:" → confirmarRemarcacaoEspera) e a multa da
 *   remarcação (metadata.tipo "multa" → aprovarMultaRemarcacao), com os
 *   mesmos efeitos do webhook HMAC antigo.
 * - Eventos que o endpoint do Stripe precisa ter habilitados (configurado no
 *   Dashboard; não há config no código): checkout.session.completed,
 *   checkout.session.async_payment_succeeded, checkout.session.async_payment_failed,
 *   checkout.session.expired, charge.updated, charge.refunded, refund.created,
 *   refund.updated, refund.failed e, para o chargeback (20261103e),
 *   charge.dispute.created, charge.dispute.updated, charge.dispute.closed,
 *   charge.dispute.funds_withdrawn, charge.dispute.funds_reinstated.
 * - Não usa a flag BION_PAGAMENTO_STRIPE: sessões já abertas continuam sendo
 *   confirmadas mesmo se a flag for desligada depois.
 */

/**
 * Recebe um webhook do Stripe conferindo a assinatura com os segredos dados.
 * - Endpoint da conta da BION: /api/pagamentos/stripe/webhook (STRIPE_WEBHOOK_SECRET).
 * - Endpoint Connect (eventos das contas conectadas, cobrança direta):
 *   /api/stripe/webhook-connect (STRIPE_WEBHOOK_SECRET_CONNECT). Na cobrança
 *   direta TODOS os eventos da cobrança (checkout.session.*, charge.*,
 *   refund.*, charge.dispute.*) chegam só por ele, com `event.account`.
 */
export async function receberWebhookStripe(
  req: NextRequest,
  segredosBrutos: (string | undefined)[],
  extra?: (evento: Stripe.Event) => Promise<Record<string, unknown> | null>,
): Promise<Response> {
  const segredos = segredosBrutos.map((x) => x?.trim()).filter((x): x is string => !!x);
  if (!segredos.length || !process.env.STRIPE_SECRET_KEY?.trim()) {
    return Response.json({ erro: "Webhook do Stripe não configurado neste ambiente." }, { status: 503 });
  }
  // Chaves misturadas (ex.: sk_live com pk_test): falha alto ANTES de
  // reivindicar o evento (nada fica marcado como processado; o Stripe
  // reentrega por até 3 dias depois que as variáveis forem corrigidas).
  if (chavesStripeBloqueadas()) {
    console.error("[stripe webhook] chaves do Stripe misturadas; evento recusado");
    return Response.json({ erro: "Chaves do Stripe inconsistentes.", codigo: "chaves_stripe_bloqueadas" }, { status: 503 });
  }
  const corpo = await req.text();
  const assinatura = req.headers.get("stripe-signature") ?? "";
  let evento: Stripe.Event | null = null;
  for (const segredo of segredos) {
    try {
      evento = stripe().webhooks.constructEvent(corpo, assinatura, segredo);
      break;
    } catch {
      /* tenta o próximo segredo */
    }
  }
  if (!evento) return Response.json({ erro: "Assinatura inválida." }, { status: 400 });

  // Evento de OUTRO modo (teste × live) com assinatura válida: ignorado SEM
  // processar e sem reivindicar, para nunca confirmar pagamento de teste em
  // produção (nem o contrário). Casos: whsec do endpoint de teste com sk_live
  // (erro de configuração, fica no log) e o endpoint Connect live, que o
  // Stripe também usa para eventos de teste das contas conectadas. Responde
  // 200 para o Stripe não desativar o endpoint por falhas repetidas.
  if (!eventoDoModoCerto(evento.livemode)) {
    console.error("[stripe webhook] evento de outro modo ignorado", evento.type, "livemode=", evento.livemode);
    return Response.json({ ok: true, ignorado: "evento_outro_modo" });
  }

  // Idempotência contra concorrência: reivindica o evento ANTES de processar
  // (StripeEvento, id único — stripe.ts do Admin). Já reivindicado → 200.
  if (!(await reivindicarEvento(evento.id, evento.type))) {
    return Response.json({ ok: true, repetido: true });
  }
  try {
    const resultado = (extra ? await extra(evento) : null) ?? (await processar(evento));
    return Response.json({ ok: true, ...resultado });
  } catch (erro) {
    // Libera a reivindicação para o Stripe reenviar: o evento não se perde.
    await liberarEvento(evento.id).catch(() => undefined);
    console.error("[stripe webhook] falha ao processar", evento.type, erro instanceof Error ? erro.message : "erro");
    return Response.json({ erro: "Falha ao processar o evento." }, { status: 500 });
  }
}

async function processar(evento: Stripe.Event): Promise<Record<string, unknown>> {
  const sessao = evento.data.object as Stripe.Checkout.Session;
  const acao = acaoDoEvento(evento.type, evento.type.startsWith("checkout.session.") ? sessao.payment_status : null);
  const conta = evento.account ?? null;

  if (acao === "reembolso") {
    // Reembolsos são do Admin (src/lib/server/stripe.ts). Modelo 21/11: a taxa
    // do cartão NUNCA volta ao médico (regra 6); o #137 saiu do código.
    const atualizados = await registrarEventoReembolsoStripe(evento);
    await estornarComissaoPorReembolsoStripe(evento);
    return { acao, atualizados };
  }
  if (acao === "disputa") {
    // Chargeback (Admin, src/lib/server/chargeback.ts): registra a disputa; o desconto ao médico é do repasse.
    const disputa = await registrarDisputaStripe(evento);
    const disputeId = (evento.data.object as { id?: string })?.id;
    let erro: unknown = null;
    // Captadores: contestação estorna a comissão (idempotente; roda também na reentrega).
    if (disputeId) await estornarComissaoPorDisputa(disputeId).catch((e) => { erro = e; });
    // Cobrança direta + falha da BION + disputa perdida: BION transfere ao
    // médico (idempotente; erro relança → evento liberado e reentregue).
    const cb = evento.account && disputeId ? await db.chargeback.findUnique({ where: { stripeDisputeId: disputeId }, select: { id: true } }) : null;
    // Perdida: devolve os 15% (independente da falha da BION). As duas rodam
    // mesmo se uma falhar; o primeiro erro relança (ambas idempotentes).
    const feeRefund = cb ? await devolverFeeChargeback(cb.id).catch((e) => { erro ??= e; return null; }) : null;
    const transferencia = cb ? await transferirFalhaBion(cb.id).catch((e) => { erro ??= e; return null; }) : null;
    // Modo plataforma (alternativa B de 27/11, 20261127c): disputa perdida sem
    // conta Connect → cobra a taxa de contestação do médico (reversão da
    // transferência enviada ou desconto em recebimentos futuros). Idempotente;
    // erro relança junto com os demais (reentrega do webhook tenta de novo).
    const cbPlataforma = !evento.account && disputeId ? await db.chargeback.findUnique({ where: { stripeDisputeId: disputeId }, select: { id: true } }) : null;
    const taxasPlataforma = cbPlataforma && (evento.data.object as Stripe.Dispute).status === "lost"
      ? await cobrarTaxasChargebackPlataforma(cbPlataforma.id).catch((e) => { erro ??= e; return null; })
      : null;
    if (erro) throw erro;
    return {
      acao, disputa,
      ...(transferencia ? { transferencia: transferencia.enviado ? "enviado" : transferencia.motivo } : {}),
      ...(feeRefund ? { feeRefund: feeRefund.enviado ? "enviado" : feeRefund.motivo } : {}),
      ...(taxasPlataforma ? { taxasPlataforma: taxasPlataforma.cobrado ? taxasPlataforma.via : taxasPlataforma.motivo } : {}),
    };
  }
  if (acao === "taxa") {
    return { acao, preenchida: await preencherTaxaDaCharge(evento.data.object as Stripe.Charge, conta) };
  }
  if (acao !== "confirmar" && acao !== "falhar" && acao !== "expirar") return { acao };

  const remarcacaoId = multaDaSessao(sessao.metadata);
  if (remarcacaoId) return processarMulta(sessao, acao, remarcacaoId, conta);

  const pagamento = await acharPagamento(sessao);
  if (!pagamento) {
    await registrarAudit(null, {
      acao: "STRIPE_PAGAMENTO_NAO_ENCONTRADO",
      categoria: "pagamento",
      severidade: "warning",
      entidade: "consulta",
      entidadeId: sessao.client_reference_id ?? undefined,
      detalhes: `Evento ${evento.type} sem pagamento correspondente`,
    });
    return { acao, ignorado: true };
  }
  if (acao === "confirmar") return confirmar(sessao, pagamento, conta);
  if (acao === "falhar") {
    const p = await falharPagamento(pagamento.id, "webhook");
    // Renovação por mensagem: pagamento falho cancela o pedido (igual ao webhook HMAC).
    if (p && !p.consultaId) await db.$transaction((tx) => cancelarRenovacaoPagamentoFalhou(p.id, tx));
    await registrarAudit(null, {
      acao: "PAGAMENTO_FALHOU",
      categoria: "pagamento",
      severidade: "warning",
      entidade: "pagamento",
      entidadeId: pagamento.id,
      detalhes: `Stripe: pagamento assíncrono falhou — consulta ${pagamento.consultaId ?? "?"}`,
    });
    return { acao, status: p?.status ?? null };
  }
  // Sessão expirada: a cobrança continua "pendente"; o paciente abre outra pelo botão Pagar.
  return { acao };
}

/**
 * charge.updated: a balance_transaction costuma chegar depois da confirmação.
 * Preenche Pagamento.stripeTaxaCentavos SÓ se ainda for null (nunca sobrescreve).
 */
async function preencherTaxaDaCharge(charge: Stripe.Charge, conta: string | null): Promise<boolean> {
  const bt = charge.balance_transaction;
  if (!bt) return false;
  const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id ?? null;
  const pagamento = await db.pagamento.findFirst({
    where: { OR: [{ stripeChargeId: charge.id }, ...(pi ? [{ stripePaymentIntentId: pi }] : [])] },
    select: { id: true, stripeTaxaCentavos: true, stripeChargeId: true },
  });
  if (!pagamento || pagamento.stripeTaxaCentavos !== null) return false;
  const taxa = await gatewayCheckout().lerTaxa(typeof bt === "string" ? bt : bt.id, conta);
  if (taxa === null) return false;
  return gravarTaxaSeVazia(pagamento.id, taxa, pagamento.stripeChargeId ? null : charge.id);
}

/** Grava a taxa só se ainda estiver vazia (updateMany condicional) e avisa o financeiro uma vez. */
async function gravarTaxaSeVazia(pagamentoId: string, taxaCentavos: number, chargeId: string | null): Promise<boolean> {
  if (chargeId) {
    await db.pagamento.updateMany({ where: { id: pagamentoId, stripeChargeId: null }, data: { stripeChargeId: chargeId } });
  }
  const r = await db.pagamento.updateMany({
    where: { id: pagamentoId, stripeTaxaCentavos: null },
    data: { stripeTaxaCentavos: taxaCentavos },
  });
  if (r.count !== 1) return false;
  await informarTaxaAoFinanceiro(pagamentoId, taxaCentavos);
  return true;
}

async function acharPagamento(s: Stripe.Checkout.Session) {
  // Só a sessão que o checkout da BION gravou. Metadata (pagamentoId) e
  // referência vazia não bastam: um médico com conta conectada consegue
  // abrir outra sessão, no Stripe dele, com esses campos.
  if (!s.id) return null;
  const p = await db.pagamento.findUnique({
    where: { stripeCheckoutSessionId: s.id },
    select: { id: true, consultaId: true, valor: true },
  });
  if (!p) return null;
  if (s.metadata?.pagamentoId && s.metadata.pagamentoId !== p.id) return null;
  if (s.client_reference_id && !referenciaConfere(s.client_reference_id, p)) return null;
  return p;
}

async function confirmar(
  s: Stripe.Checkout.Session,
  pagamento: { id: string; consultaId: string | null; valor: number },
  conta: string | null,
) {
  if (!valorConfere(s.amount_total, pagamento.valor) || !moedaConfere(s.currency, moedaCheckout())) {
    await registrarAudit(null, {
      acao: "STRIPE_VALOR_DIVERGENTE",
      categoria: "pagamento",
      severidade: "critical",
      entidade: "pagamento",
      entidadeId: pagamento.id,
      detalhes: `Valor/moeda pagos (${s.amount_total} ${s.currency ?? "?"}) diferentes da cobrança — não confirmado`,
    });
    return { acao: "confirmar", confirmado: false };
  }
  const paymentIntentId = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id ?? null;
  let cobranca: { chargeId: string | null; taxaCentavos: number | null } = { chargeId: null, taxaCentavos: null };
  if (paymentIntentId) {
    try {
      cobranca = await gatewayCheckout().lerCobranca(paymentIntentId, conta);
    } catch {
      /* sem taxa agora; o pagamento confirma do mesmo jeito */
    }
  }
  // A sessão já é a gravada pelo checkout (acharPagamento). Não se
  // escreve aqui o id que veio no aviso: isso amarraria uma sessão
  // aberta fora da BION a uma cobrança pendente.
  if (paymentIntentId) {
    await db.pagamento.updateMany({ where: { id: pagamento.id, stripePaymentIntentId: null }, data: { stripePaymentIntentId: paymentIntentId } });
  }
  // Fonte da verdade da marca: o evento pago. event.account = cobrança direta
  // (grava a conta ANTES de confirmar, tira do repasse PIX); null = plataforma
  // (limpa marca de sessão direta abandonada).
  await gravarContaMedicoDaCobranca({ pagamentoId: pagamento.id }, conta);
  if (cobranca.chargeId) {
    await db.pagamento.updateMany({ where: { id: pagamento.id, stripeChargeId: null }, data: { stripeChargeId: cobranca.chargeId } });
  }
  if (cobranca.taxaCentavos !== null) await gravarTaxaSeVazia(pagamento.id, cobranca.taxaCentavos, null);

  // Avisa e audita SÓ se esta chamada moveu o pagamento para "confirmado"
  // (updateMany condicional, count === 1). Evento repetido ou
  // async_payment_succeeded depois do completed não avisam de novo.
  const { pagamento: p, mudou } = await confirmarPagamentoSeMudou(pagamento.id, "webhook");
  // Compra confirmada: avisa a API de Conversões UMA vez (o event_id derruba
  // reentrega) e só se o paciente aceitou a medição. Falha da Meta não afeta
  // a confirmação. O Google recebe a mesma compra pelo Measurement Protocol,
  // com `transaction_id` fixo, então também não conta duas vezes.
  if (mudou && p) {
    await enviarCompraMeta(p.id);
    await enviarCompraGoogle(p.id);
  }
  // Efeitos idempotentes rodam mesmo em reentrega (uma tentativa anterior pode
  // ter confirmado e falhado antes deles; o Stripe reenvia e eles completam).
  const efeito = p?.status === "confirmado" ? await efeitosDaCobranca(p.id, p.consultaId) : null;
  if (!mudou) return { acao: "confirmar", confirmado: p?.status === "confirmado", repetido: true };
  if (!p?.consultaId) {
    await registrarAudit(null, {
      acao: "PAGAMENTO_CONFIRMADO",
      categoria: "pagamento",
      entidade: "pagamento",
      entidadeId: p?.id,
      detalhes: `Pagamento confirmado via Stripe — renovação (${efeito ?? "sem_pedido"})`,
    });
    return { acao: "confirmar", confirmado: !!p };
  }
  const consulta = await db.consulta.findUnique({
    where: { id: p.consultaId },
    include: { medico: { select: { nome: true } } },
  });
  // Espera do médico: o aviso próprio já saiu em avisarPacienteEspera.
  if (consulta?.status === "confirmada" && !efeito) {
    await db.notificacao.create({
      data: {
        tipo: "agenda",
        titulo: "Consulta confirmada",
        texto: `Pagamento aprovado — ${consulta.especialidade} com ${consulta.medico.nome} (${quandoClinica(consulta.dataInicio)}) está confirmada. Faça sua triagem até 5 minutos antes do horário.`,
        usuarioId: consulta.pacienteId,
      },
    });
  }
  await registrarAudit(null, {
    acao: "PAGAMENTO_CONFIRMADO",
    categoria: "pagamento",
    entidade: "pagamento",
    entidadeId: p.id,
    detalhes: `Pagamento confirmado via Stripe — consulta ${p.consultaId} (status: ${consulta?.status ?? "?"})`,
  });
  return { acao: "confirmar", confirmado: true };
}

/**
 * Efeitos do pagamento confirmado além da consulta (todos idempotentes):
 * renovação (sem consulta) → pedido vai para a fila do médico; diferença da
 * espera ("espera:") → troca a consulta ou devolve se a reserva venceu.
 */
async function efeitosDaCobranca(pagamentoId: string, consultaId: string | null): Promise<string | null> {
  if (!consultaId) return db.$transaction((tx) => confirmarPagamentoRenovacao(pagamentoId, tx));
  const espera = await confirmarRemarcacaoEspera(pagamentoId);
  if (espera) await avisarPacienteEspera(pagamentoId, espera);
  return espera;
}

/** Multa da remarcação (sem Pagamento): confirma ou falha a RemarcacaoPendente. */
async function processarMulta(s: Stripe.Checkout.Session, acao: "confirmar" | "falhar" | "expirar", remarcacaoId: string, conta: string | null = null) {
  const r = await db.remarcacaoPendente.findUnique({
    where: { id: remarcacaoId },
    select: { id: true, consultaId: true, multaCentavos: true, gatewayRef: true },
  });
  const pi = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id ?? null;
  // A sessão aberta pela BION fica em gatewayRef ("stripe_cs:…") até a
  // aprovação, que troca por "stripe_pi:…". Reentrega do mesmo aviso ainda
  // confere. Outra sessão, mesmo com o id da remarcação no metadata, não.
  const sessaoNossa = podeConfirmarPelaSessao(s.id, sessaoDaMulta(r?.gatewayRef));
  const mesmoAviso = !!pi && r?.gatewayRef === `stripe_pi:${pi}`;
  if (!r || (!sessaoNossa && !mesmoAviso) || (s.client_reference_id && s.client_reference_id !== `multa:${r.id}`)) {
    await registrarAudit(null, {
      acao: "STRIPE_PAGAMENTO_NAO_ENCONTRADO",
      categoria: "pagamento",
      severidade: "warning",
      entidade: "remarcacao",
      entidadeId: remarcacaoId,
      detalhes: "Evento de multa sem remarcação correspondente",
    });
    return { acao, ignorado: true };
  }
  if (acao === "expirar") return { acao }; // a reserva vence sozinha (expiraEm)
  if (acao === "falhar") {
    const f = await falharMultaRemarcacao(r.id, "webhook");
    await registrarAudit(null, {
      acao: "MULTA_REMARCACAO_FALHOU",
      categoria: "pagamento",
      severidade: "warning",
      entidade: "consulta",
      entidadeId: r.consultaId,
      detalhes: `Stripe: falha na multa da remarcação ${r.id}; consulta mantida na data original`,
    });
    return { acao, status: f?.status ?? null };
  }
  if (!valorConfere(s.amount_total, r.multaCentavos / 100) || !moedaConfere(s.currency, moedaCheckout())) {
    await registrarAudit(null, {
      acao: "STRIPE_VALOR_DIVERGENTE",
      categoria: "pagamento",
      severidade: "critical",
      entidade: "consulta",
      entidadeId: r.consultaId,
      detalhes: `Valor/moeda pagos (${s.amount_total} ${s.currency ?? "?"}) diferentes da multa da remarcação ${r.id} — não confirmado`,
    });
    return { acao: "confirmar", confirmado: false };
  }
  // Fonte da verdade: o evento pago. event.account = multa na conta do médico
  // (fora do repasse PIX); null = plataforma (limpa marca de sessão abandonada).
  await gravarContaMedicoDaCobranca({ remarcacaoId: r.id }, conta);
  const res = await aprovarMultaRemarcacao(r.id, "webhook", pi ? `stripe_pi:${pi}` : undefined);
  if (!res) return { acao: "confirmar", confirmado: false };
  if (!res.jaProcessada) {
    await registrarAudit(null, {
      acao: res.aplicada ? "CONSULTA_REMARCADA_MULTA_PAGA" : "MULTA_REMARCACAO_REEMBOLSADA",
      categoria: "pagamento",
      severidade: res.aplicada ? "info" : "warning",
      entidade: "consulta",
      entidadeId: res.remarcacao.consultaId,
      detalhes: res.aplicada
        ? `Multa paga (Stripe); consulta remarcada para ${quandoClinica(res.remarcacao.novaData)}`
        : "Multa paga (Stripe) com a reserva já cancelada/expirada ou horário ocupado; consulta não movida, multa em reembolso",
    });
  }
  return { acao: "confirmar", confirmado: true, aplicada: res.aplicada };
}

/**
 * ÚNICO ponto de chamada do financeiro com a taxa real do gateway: grava a
 * taxa validada em Pagamento.stripeTaxaCentavos, que o repasse desconta dos
 * 85% do médico (no reembolso integral a taxa fica com o app).
 */
async function informarTaxaAoFinanceiro(pagamentoId: string, taxaCentavos: number | null): Promise<void> {
  await registrarTaxaGateway(pagamentoId, taxaCentavos);
}
