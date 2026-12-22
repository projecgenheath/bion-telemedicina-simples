import "server-only";
import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import type { ContextoConsulta, SessaoDoLink } from "@/lib/server/acesso-paciente-link";
import { hashTokenAcesso } from "@/lib/server/acesso-consulta";
import { comissaoPlataformaConnect, gatewayCheckout } from "@/lib/server/gateway-pagamento";
import { contaMedicoDaCobranca, gravarContaMedicoDaCobranca } from "@/lib/server/marca-cobranca-direta";
import { criarCobranca } from "@/lib/server/pagamentos";
import { modoCobrancaStripe, stripeConnectAtivo } from "@/lib/server/stripe";
import { contaStripeDoMedico, medicoPodeSerCobrado } from "@/lib/medico-cobravel";
import { prazoPagamento } from "@/lib/reserva-consulta-logica";
import type { VoltasCheckout } from "@/lib/stripe-checkout-hospedado";
import { conferirChavesStripe } from "@/lib/stripe-modo";
import {
  avaliarElegibilidade,
  chaveIdempotencia,
  descritorSufixo,
  ERRO_PAGAMENTO_INDISPONIVEL,
  expiracaoReservaSeg,
  metodosCheckout,
  moedaCheckout,
  stripeAtivo,
  type DadosConnect,
} from "@/lib/stripe-checkout-logica";

/**
 * Checkout do paciente SEM conta (/c/<token>). Mesmas regras do checkout do
 * app (valor do banco, só cartão, 15% da BION, trava de chaves, Connect), mas
 * na página do Stripe, com volta para o próprio link. Assim nenhum script de
 * terceiro de pagamento é carregado em /c/*.
 *
 * NUNCA marca nada como pago: só o webhook confirma, pela sessão gravada em
 * Pagamento.stripeCheckoutSessionId (igual ao app).
 */
const ERRO_PRAZO_PAGAMENTO = "O prazo para pagar terminou. Peça um novo agendamento a quem marcou a sua consulta.";
const indisponivel = () =>
  Response.json({ erro: ERRO_PAGAMENTO_INDISPONIVEL, codigo: "pagamento_indisponivel" }, { status: 503 });
const emProcessamento = () =>
  Response.json(
    { erro: "Seu pagamento está sendo processado. Aguarde alguns instantes.", codigo: "pagamento_em_processamento" },
    { status: 409 },
  );

export function abrirCheckoutDoLink(req: NextRequest, token: string, s: SessaoDoLink): Promise<Response> {
  return abrirCheckoutHospedado(req, s, {
    voltas: { sucesso: `/c/${token}?pagamento=sucesso`, cancelado: `/c/${token}?pagamento=cancelado` },
    chave: `link-${s.consulta.id}-${hashTokenAcesso(token).slice(0, 8)}`,
    origem: "link do paciente",
  });
}

/** Usado pelo link e pelo portal por CPF. `voltas` são caminhos do próprio app; quem chama já conferiu dono e aceite. */
export async function abrirCheckoutHospedado(
  req: NextRequest,
  s: ContextoConsulta,
  o: { voltas: VoltasCheckout; chave: string; origem: string },
): Promise<Response> {
  const c = s.consulta;
  if (!stripeAtivo()) return indisponivel();
  const eleg = avaliarElegibilidade(c, s.usuario.id);
  if (!eleg.ok) return Response.json({ erro: eleg.erro }, { status: eleg.status });
  // Depois do prazo o job cancela em até 2 min: não abre cobrança nesse intervalo.
  if (prazoPagamento(c).getTime() <= Date.now()) {
    return Response.json({ erro: ERRO_PRAZO_PAGAMENTO, codigo: "prazo_encerrado" }, { status: 409 });
  }

  const chaves = conferirChavesStripe();
  if (chaves.bloqueios.length) {
    console.error("[checkout-link] chaves do Stripe inconsistentes:", chaves.bloqueios.map((b) => b.codigo).join(", "));
    return indisponivel();
  }

  const modo = stripeConnectAtivo() ? modoCobrancaStripe() : "plataforma";
  let connect: DadosConnect | null = null;
  if (modo !== "plataforma") {
    const contaMedico = contaStripeDoMedico(c.medico.perfilMedico?.stripeAccountId);
    if (!contaMedico || !(await medicoPodeSerCobrado(modo, contaMedico))) {
      return Response.json(
        { erro: "Este médico ainda não pode receber pagamento online. Fale com quem agendou sua consulta.", codigo: "medico_sem_conta" },
        { status: 409 },
      );
    }
    connect = { contaMedico, taxaPlataformaCentavos: comissaoPlataformaConnect("consulta", eleg.valorCentavos) };
  }
  const contaDireta = modo === "direta" && connect ? connect.contaMedico : null;

  const gateway = gatewayCheckout();
  const cobranca = await criarCobranca(c.id, c.valor, "cartao");
  const anterior = cobranca.stripeCheckoutSessionId;
  if (anterior) {
    // Fecha a sessão anterior antes de abrir outra: a URL de volta precisa ser
    // a do link atual e nunca pode haver duas sessões pagáveis ao mesmo tempo.
    const antiga = await gateway.lerSessao(anterior, cobranca.stripeContaMedico ?? contaDireta);
    if (!antiga) return indisponivel();
    if (antiga.status === "complete") return emProcessamento();
    if (antiga.status === "open" && !(await gateway.expirarSessao(anterior, cobranca.stripeContaMedico ?? contaDireta))) {
      return emProcessamento();
    }
  }

  const base = (process.env.NEXT_PUBLIC_APP_URL?.trim() || req.nextUrl.origin).replace(/\/+$/, "");
  const sessao = await gateway.criarSessaoHospedada(
    {
      consultaId: c.id,
      pacienteId: s.usuario.id,
      pagamentoId: cobranca.id,
      tipo: "consulta",
      // Minuto cheio: dois cliques seguidos mandam os mesmos parâmetros (idempotência do Stripe).
      expiraEmSeg: Math.ceil(expiracaoReservaSeg() / 60) * 60,
      valorCentavos: eleg.valorCentavos,
      moeda: moedaCheckout(),
      metodos: metodosCheckout(),
      descricao: `Teleconsulta BION com ${c.medico.nome}`,
      baseUrl: base,
      email: null, // o e-mail do usuário técnico não existe de verdade
      modo,
      connect,
      descritorSufixo: descritorSufixo(),
    },
    { sucesso: `${base}${o.voltas.sucesso}`, cancelado: `${base}${o.voltas.cancelado}` },
    chaveIdempotencia(o.chave, eleg.valorCentavos, anterior),
  );
  if (!sessao.url) return indisponivel();

  await db.pagamento.update({
    where: { id: cobranca.id },
    data: { stripeCheckoutSessionId: sessao.id, metodo: "cartao", ...(cobranca.status === "falhou" ? { status: "pendente" } : {}) },
  });
  await gravarContaMedicoDaCobranca({ pagamentoId: cobranca.id }, contaMedicoDaCobranca(modo, connect));
  await registrarAudit(usuarioSemNome(s.usuario), {
    acao: "CHECKOUT_STRIPE_CRIADO",
    categoria: "pagamento",
    entidade: "consulta",
    entidadeId: c.id,
    detalhes: `Checkout aberto pelo ${o.origem} (${eleg.valorCentavos} centavos)`,
  });
  return Response.json({ url: sessao.url });
}
