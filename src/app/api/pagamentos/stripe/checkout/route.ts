import { NextRequest } from "next/server";
import { consultaDoPaciente, idPacienteNaConsulta } from "@/lib/server/sessao-paciente-cpf";
import { db } from "@/lib/db";
import { exigirSessao, registrarAudit } from "@/lib/server/auth";
import { aceiteVigentePendente } from "@/lib/server/aceite-termos";
import { falha } from "@/lib/server/http";
import { criarCobranca } from "@/lib/server/pagamentos";
import { comissaoPlataformaConnect, gatewayCheckout } from "@/lib/server/gateway-pagamento";
import { ChavesStripeBloqueadasError, modoCobrancaStripe, stripeConnectAtivo } from "@/lib/server/stripe";
import { conferirChavesStripe } from "@/lib/stripe-modo";
import { contaStripeDoMedico, medicoPodeSerCobrado } from "@/lib/medico-cobravel";
import { contaMedicoDaCobranca, gravarContaMedicoDaCobranca } from "@/lib/server/marca-cobranca-direta";
import {
  avaliarElegibilidade,
  avaliarMulta,
  sessaoDaMulta,
  PREFIXO_SESSAO_MULTA,
  avaliarPagamentoAvulso,
  expiracaoReservaSeg,
  type TipoCobranca,
  chavePublicaCartao,
  ERRO_PAGAMENTO_INDISPONIVEL,
  chaveIdempotencia,
  descritorSufixo,
  metodosCheckout,
  moedaCheckout,
  type DadosConnect,
  sessaoReaproveitavel,
  stripeAtivo,
  RESERVA_CONSULTA_MIN,
} from "@/lib/stripe-checkout-logica";

/**
 * Checkout do paciente (Stripe), atrás da flag BION_PAGAMENTO_STRIPE=true.
 *
 * POST { consultaId } | { pagamentoId } | { remarcacaoId } → { clientSecret, chavePublica }
 *   da sessão embutida (reaproveita a aberta). O paciente paga na própria tela.
 *   A resposta não traz URL de outra página. Só cartão, nunca Pix:
 *   - consultaId: a consulta (ou, se for a consulta nova da espera do médico,
 *     a diferença da remarcação);
 *   - pagamentoId: renovação de receita (Pagamento sem consulta,
 *     "renovacao:<pedido>") ou diferença da espera ("espera:<espera>");
 *   - remarcacaoId: multa da remarcação com ≤24 h (sem Pagamento).
 *   O valor vem SEMPRE do banco. Esta rota NUNCA marca nada como pago: só o
 *   webhook /api/pagamentos/stripe/webhook confirma.
 * GET ?consultaId= → { ativo, status, pago } para as telas de sucesso/cancelado
 *   (o paciente dono acompanha a confirmação do webhook).
 */

const ERRO_ACEITE = "Para pedir uma nova consulta ou renovação, aceite os termos atualizados.";

const selecaoConsulta = {
  id: true,
  pacienteId: true,
  pacienteSemContaId: true,
  status: true,
  pago: true,
  valor: true,
  dataInicio: true,
  createdAt: true,
  tipoAtendimento: true,
  especialidade: true,
  medicoId: true,
  medico: { select: { nome: true } },
  pagamento: { select: { id: true, status: true, gatewayRef: true } },
} as const;

export async function GET(req: NextRequest) {
  try {
    const ativo = stripeAtivo();
    const consultaId = req.nextUrl.searchParams.get("consultaId");
    if (!consultaId) return Response.json({ ativo });
    const usuario = await exigirSessao();
    const c = await db.consulta.findUnique({ where: { id: consultaId }, select: { pacienteId: true, status: true, pago: true, pagamento: { select: { id: true, valor: true } } } });
    if (!c || !consultaDoPaciente(usuario, c)) return Response.json({ erro: "Consulta não encontrada." }, { status: 404 });
    return Response.json({
      ativo,
      status: c.status,
      pago: c.pago,
      // Para o Purchase do navegador (mesmo event_id do servidor).
      pagamento: c.pagamento ? { id: c.pagamento.id, valor: c.pagamento.valor } : null,
    });
  } catch (erro) {
    return falha(erro);
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!stripeAtivo()) {
      return Response.json({ erro: "Pagamento online indisponível neste ambiente.", ativo: false }, { status: 404 });
    }
    const usuario = await exigirSessao();
    if (usuario.role !== "PACIENTE") {
      return Response.json({ erro: "Só o paciente da consulta pode pagar." }, { status: 403 });
    }
    let pendente = true;
    try {
      pendente = await aceiteVigentePendente(usuario.id, "PACIENTE");
    } catch {
      pendente = true; // falha fechada
    }
    if (pendente) return Response.json({ erro: ERRO_ACEITE, codigo: "ACEITE_TERMOS_PENDENTE" }, { status: 403 });

    const body = (await req.json().catch(() => ({}))) as { consultaId?: unknown; pagamentoId?: unknown; remarcacaoId?: unknown };
    const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || req.nextUrl.origin;
    if (typeof body.remarcacaoId === "string" && body.remarcacaoId) {
      return await checkoutMulta(usuario, body.remarcacaoId, base);
    }
    if (typeof body.pagamentoId === "string" && body.pagamentoId) {
      return await checkoutAvulso(usuario, body.pagamentoId, base);
    }
    const consultaId = typeof body.consultaId === "string" ? body.consultaId : "";
    const c = await db.consulta.findUnique({ where: { id: consultaId }, select: selecaoConsulta });
    // Consulta nova da espera do médico: paga a diferença pelo Pagamento dela.
    if (c?.pagamento?.gatewayRef?.startsWith("espera:")) {
      return await checkoutAvulso(consultaDoPaciente(usuario, c) ? { ...usuario, id: idPacienteNaConsulta(usuario, c) } : usuario, c.pagamento.id, base);
    }
    const eleg = avaliarElegibilidade(c, c ? idPacienteNaConsulta(usuario, c) : usuario.id);
    if (!eleg.ok) return Response.json({ erro: eleg.erro }, { status: eleg.status });
    const consulta = c!;

    // Cobrança "pendente" (idempotente por consulta), com o valor do banco.
    const cobranca = await criarCobranca(consulta.id, consulta.valor, "cartao");
    return await abrirSessao(usuario, {
      tipo: "consulta",
      consultaId: consulta.id,
      pagamentoId: cobranca.id,
      remarcacaoId: null,
      medicoId: consulta.medicoId,
      valorCentavos: eleg.valorCentavos,
      descricao: `Teleconsulta BION — ${consulta.especialidade} com ${consulta.medico.nome}`,
      entidade: { tipo: "consulta", id: consulta.id },
      base,
      // Sessão do Stripe expira junto com a reserva (31 min); o horário volta
      // a ficar livre para outro paciente depois disso.
      expiraEmSeg: expiracaoReservaSeg(),
      quando: consulta.dataInicio,
      reservaExpiraEm: new Date(consulta.createdAt.getTime() + RESERVA_CONSULTA_MIN * 60_000),
    });
  } catch (erro) {
    // Chaves misturadas barradas na fábrica stripe(): mesma resposta do bloqueio do checkout.
    if (erro instanceof ChavesStripeBloqueadasError) return Response.json({ erro: ERRO_PAGAMENTO_INDISPONIVEL, codigo: "pagamento_indisponivel" }, { status: 503 });
    return falha(erro);
  }
}

type Usuario = Awaited<ReturnType<typeof exigirSessao>>;

type Alvo = {
  tipo: TipoCobranca;
  consultaId: string | null;
  pagamentoId: string | null;
  remarcacaoId: string | null;
  medicoId: string;
  valorCentavos: number;
  descricao: string;
  entidade: { tipo: string; id: string };
  base: string;
  expiraEmSeg?: number | null;
  /** Só na multa: sessão já aberta (RemarcacaoPendente.gatewayRef "stripe_cs:<id>"). */
  sessaoMulta?: string | null;
  /** Quando a consulta acontece (resumo do cartão). */
  quando?: Date | null;
  /** Quando a reserva do horário vence (resumo do cartão). */
  reservaExpiraEm?: Date | null;
};

/**
 * Renovação de receita (Pagamento sem consulta, "renovacao:<pedido>") ou
 * diferença da remarcação da espera do médico ("espera:<espera>"), por cartão.
 */
async function checkoutAvulso(usuario: Usuario, pagamentoId: string, base: string) {
  const p = await db.pagamento.findUnique({
    where: { id: pagamentoId },
    select: {
      id: true,
      status: true,
      valor: true,
      gatewayRef: true,
      pedidoRenovacao: { select: { pacienteId: true, status: true, medicoId: true, documento: { select: { status: true } } } },
      consulta: { select: { id: true, pacienteId: true, status: true, medicoId: true, especialidade: true, medico: { select: { nome: true } } } },
    },
  });
  const esperaId = p?.gatewayRef?.startsWith("espera:") ? p.gatewayRef.slice("espera:".length) : null;
  const espera = esperaId
    ? await db.esperaMedico.findUnique({ where: { id: esperaId }, select: { status: true, reservaExpiraEm: true, consultaNovaId: true } })
    : null;
  const eleg = avaliarPagamentoAvulso(
    p
      ? {
          id: p.id,
          status: p.status,
          valor: p.valor,
          gatewayRef: p.gatewayRef,
          pedidoRenovacao: p.pedidoRenovacao,
          consulta: p.consulta,
          // A espera só vale se a consulta nova dela for a deste pagamento.
          espera: espera && espera.consultaNovaId === p.consulta?.id
            ? { status: espera.status, reservaExpiraEmMs: espera.reservaExpiraEm?.getTime() ?? null }
            : null,
        }
      : null,
    usuario.id,
  );
  if (!eleg.ok) return Response.json({ erro: eleg.erro }, { status: eleg.status });
  const pg = p!;
  if (eleg.tipo === "renovacao" && pg.pedidoRenovacao?.documento?.status === "cancelado") {
    // 20261103a: receita cancelada pelo médico → nenhuma cobrança nova.
    return Response.json({ erro: "Esta receita foi cancelada pelo médico. A renovação não pode mais ser paga." }, { status: 409 });
  }
  if (eleg.tipo === "renovacao") {
    return abrirSessao(usuario, {
      tipo: "renovacao",
      consultaId: null,
      pagamentoId: pg.id,
      remarcacaoId: null,
      medicoId: pg.pedidoRenovacao!.medicoId,
      valorCentavos: eleg.valorCentavos,
      descricao: "Renovação de receita BION",
      entidade: { tipo: "pedido_renovacao", id: pg.gatewayRef!.slice("renovacao:".length) },
      base,
    });
  }
  const c = pg.consulta!;
  return abrirSessao(usuario, {
    tipo: "espera",
    consultaId: c.id,
    pagamentoId: pg.id,
    remarcacaoId: null,
    medicoId: c.medicoId,
    valorCentavos: eleg.valorCentavos,
    descricao: `Diferença da remarcação BION — ${c.especialidade} com ${c.medico.nome}`,
    entidade: { tipo: "consulta", id: c.id },
    base,
    expiraEmSeg: expiracaoReservaSeg(),
  });
}

/** Multa da remarcação com ≤24 h (RemarcacaoPendente, sem Pagamento), por cartão. */
async function checkoutMulta(usuario: Usuario, remarcacaoId: string, base: string) {
  const r = await db.remarcacaoPendente.findUnique({
    where: { id: remarcacaoId },
    select: {
      id: true,
      status: true,
      multaCentavos: true,
      expiraEm: true,
      gatewayRef: true,
      consulta: { select: { id: true, pacienteId: true, medicoId: true, especialidade: true, medico: { select: { nome: true } } } },
    },
  });
  const eleg = avaliarMulta(r ? { id: r.id, status: r.status, multaCentavos: r.multaCentavos, expiraEmMs: r.expiraEm.getTime(), consulta: r.consulta } : null, usuario.id);
  if (!eleg.ok) return Response.json({ erro: eleg.erro }, { status: eleg.status });
  const rem = r!;
  return abrirSessao(usuario, {
    tipo: "multa",
    consultaId: null,
    pagamentoId: null,
    remarcacaoId: rem.id,
    medicoId: rem.consulta.medicoId,
    valorCentavos: eleg.valorCentavos,
    descricao: `Taxa de remarcação BION — ${rem.consulta.especialidade} com ${rem.consulta.medico.nome}`,
    entidade: { tipo: "consulta", id: rem.consulta.id },
    base,
    expiraEmSeg: expiracaoReservaSeg(),
    // 2º clique: reaproveita a sessão aberta (a chave de idempotência é a mesma,
    // mas expires_at mudaria e o Stripe recusaria com 400).
    sessaoMulta: sessaoDaMulta(rem.gatewayRef),
  });
}

/** Abre (ou reaproveita) a sessão de Checkout de qualquer cobrança do paciente. */
async function abrirSessao(usuario: Usuario, a: Alvo) {
  // Sessão anterior: só quem tem Pagamento guarda (a multa usa a chave por remarcação).
  const atual = a.pagamentoId
    ? await db.pagamento.findUnique({ where: { id: a.pagamentoId }, select: { id: true, status: true, stripeCheckoutSessionId: true } })
    : null;
  const sessaoAnterior = a.tipo === "multa" ? a.sessaoMulta ?? null : atual?.stripeCheckoutSessionId ?? null;

  // Modo de cobrança (plataforma por padrão; Connect só com STRIPE_CONNECT=true).
  const modo = stripeConnectAtivo() ? modoCobrancaStripe() : "plataforma";
  // Teste ou live vem só das variáveis. Chaves misturadas (ex.: sk_live com
  // pk_test, ou STRIPE_MOEDA≠brl em live): recusa antes de criar qualquer coisa.
  const chaves = conferirChavesStripe();
  if (chaves.bloqueios.length) {
    const motivos = chaves.bloqueios.map((b) => b.codigo).join(", ");
    await registrarAudit(usuario, {
      acao: "CHECKOUT_STRIPE_BLOQUEADO_CHAVES",
      categoria: "pagamento",
      severidade: "critical",
      entidade: a.entidade.tipo,
      entidadeId: a.entidade.id,
      detalhes: `Chaves do Stripe inconsistentes (${motivos}; modo ${modo}): cobrança recusada`,
    });
    console.error("[checkout-stripe] chaves do Stripe inconsistentes:", motivos);
    return Response.json({ erro: "Pagamento online indisponível no momento.", codigo: "pagamento_indisponivel" }, { status: 503 });
  }
  // Chave pública do MESMO modo da secreta (pk_test_ com sk_test_, pk_live_
  // com sk_live_). Sem ela o formulário embutido não abre: nada é cobrado.
  if (!chavePublicaCartao()) {
    return Response.json(
      { erro: "O pagamento no aplicativo ainda não está disponível. Nada foi cobrado.", codigo: "pagamento_indisponivel" },
      { status: 503 },
    );
  }
  if (chaves.modo === "live") console.warn("[checkout-stripe] MODO LIVE: cobrança real", a.tipo, a.entidade.id);
  let connect: DadosConnect | null = null;
  if (modo !== "plataforma") {
    const medico = await db.perfilMedico.findUnique({ where: { userId: a.medicoId }, select: { stripeAccountId: true } });
    const contaMedico = contaStripeDoMedico(medico?.stripeAccountId);
    // `!contaMedico` não é redundante para o TypeScript: estreita para string
    // (usado em `connect` abaixo); medicoPodeSerCobrado é a regra compartilhada
    // (conta existe E onboarding completo: charges_enabled + payouts_enabled).
    if (!contaMedico) {
      return Response.json(
        { erro: "Este médico ainda não pode receber pagamento online. Escolha outro horário ou outro médico.", codigo: "medico_sem_conta" },
        { status: 409 },
      );
    }
    if (!(await medicoPodeSerCobrado(modo, contaMedico))) {
      return Response.json(
        { erro: "O cadastro de recebimento deste médico no Stripe ainda não foi concluído. Escolha outro horário ou outro médico.", codigo: "medico_onboarding_incompleto" },
        { status: 409 },
      );
    }
    connect = { contaMedico, taxaPlataformaCentavos: comissaoPlataformaConnect(a.tipo, a.valorCentavos) };
  }

  const gateway = gatewayCheckout();
  const contaDireta = modo === "direta" && connect ? connect.contaMedico : null;
  const resumo = {
    titulo: a.descricao,
    valorCentavos: a.valorCentavos,
    quando: a.quando?.toISOString() ?? null,
    reservaExpiraEm: a.reservaExpiraEm?.toISOString() ?? null,
  };
  // Conta conectada que recebe esta cobrança (direta/destino) — é a marca que
  // tira o pagamento do repasse PIX. Ver gravarContaMedicoDaCobranca.
  const contaMedicoMarca = contaMedicoDaCobranca(modo, connect);
  if (sessaoAnterior) {
    const s = await gateway.lerSessao(sessaoAnterior, contaDireta);
    if (s && sessaoReaproveitavel(s, a.valorCentavos)) return respostaNoApp(s, contaDireta, resumo);
    // Sessão antiga de página externa: encerra, para não cobrar duas vezes.
    if (s?.status === "open") await gateway.expirarSessao(sessaoAnterior, contaDireta);
  }

  const sessao = await gateway.criarSessao(
    {
      consultaId: a.consultaId,
      pacienteId: usuario.id,
      pagamentoId: a.pagamentoId,
      tipo: a.tipo,
      remarcacaoId: a.remarcacaoId,
      expiraEmSeg: a.expiraEmSeg ?? null,
      valorCentavos: a.valorCentavos,
      moeda: moedaCheckout(),
      metodos: metodosCheckout(),
      descricao: a.descricao,
      baseUrl: a.base,
      email: usuario.email,
      modo,
      connect,
      descritorSufixo: descritorSufixo(),
    },
    chaveIdempotencia(a.tipo === "multa" ? `multa-${a.remarcacaoId}` : a.consultaId ?? `pagamento-${a.pagamentoId}`, a.valorCentavos, sessaoAnterior),
  );
  if (a.pagamentoId) {
    await db.pagamento.update({
      where: { id: a.pagamentoId },
      // Tentativa nova depois de falha volta a "pendente" (na espera, a falha
      // libera a reserva e o checkout já recusou antes de chegar aqui).
      // Pagamento pendente antigo criado como Pix e reaproveitado aqui passa a cartão.
      data: { stripeCheckoutSessionId: sessao.id, metodo: "cartao", ...(atual?.status === "falhou" ? { status: "pendente" } : {}) },
    });
    await gravarContaMedicoDaCobranca({ pagamentoId: a.pagamentoId }, contaMedicoMarca);
  }
  if (a.tipo === "multa" && a.remarcacaoId) {
    // Guarda a sessão aberta (só enquanto pendente; o webhook troca por stripe_pi:).
    await db.remarcacaoPendente.updateMany({
      where: { id: a.remarcacaoId, status: "pendente" },
      data: { gatewayRef: `${PREFIXO_SESSAO_MULTA}${sessao.id}` },
    });
    await gravarContaMedicoDaCobranca({ remarcacaoId: a.remarcacaoId }, contaMedicoMarca);
  }
  await registrarAudit(usuario, {
    acao: "CHECKOUT_STRIPE_CRIADO",
    categoria: "pagamento",
    entidade: a.entidade.tipo,
    entidadeId: a.entidade.id,
    detalhes: `Sessão de checkout aberta (${a.tipo}, ${a.valorCentavos} centavos)`,
  });
  return respostaNoApp(sessao, contaDireta, resumo);
}

/**
 * O que a tela precisa para montar o cartão aqui. Nunca a URL de outra página.
 * O resumo (o que está sendo pago e até quando o horário fica reservado) vai
 * junto para o cartão não depender de outra chamada.
 */
function respostaNoApp(
  s: { clientSecret: string | null },
  conta: string | null,
  resumo: { titulo: string; valorCentavos: number; quando: string | null; reservaExpiraEm: string | null },
) {
  const chavePublica = chavePublicaCartao();
  if (!s.clientSecret || !chavePublica) {
    return Response.json(
      { erro: "O pagamento no aplicativo ainda não está disponível. Nada foi cobrado.", codigo: "pagamento_indisponivel" },
      { status: 503 },
    );
  }
  return Response.json({
    clientSecret: s.clientSecret,
    chavePublica,
    resumo,
    ...(conta?.startsWith("acct_") ? { conta } : {}),
  });
}
