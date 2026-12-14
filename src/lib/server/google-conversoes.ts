/**
 * Conversão de compra enviada pelo servidor (GA4 Measurement Protocol).
 *
 * É o equivalente Google do que a API de Conversões faz para a Meta: cobre
 * quem paga e fecha a aba antes de a tela de sucesso carregar. Só envia quando
 * o paciente aceitou a medição (o registro de consentimento está na
 * `OrigemAquisicao`) e quando `NEXT_PUBLIC_GA4_ID` + `GA4_API_SECRET` existem.
 *
 * O que vai para o Google: valor, moeda, `transaction_id` (deduplicação),
 * `gclid` do último clique e e-mail/telefone em SHA-256. Nunca nome, CPF,
 * dado de saúde, médico, especialidade ou conteúdo de consulta.
 *
 * O `client_id` é um hash do id interno do paciente: o GA4 exige um
 * identificador, e o id cru do banco não precisa sair de casa.
 */

import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { ehContaDemo } from "@/lib/contas-demo";
import { emailNormalizado, idGa4, telefoneNormalizado, corpoCompraGoogle } from "@/lib/aquisicao/google-logica";

const URL_COLETA = "https://www.google-analytics.com/mp/collect";

function segredo(): string | null {
  return process.env.GA4_API_SECRET?.trim() || null;
}

/** Medição pelo servidor ligada? Sem GA4 ou sem segredo, nada sai. */
export function googleServidorConfigurado(): boolean {
  return Boolean(idGa4(process.env.NEXT_PUBLIC_GA4_ID) && segredo());
}

function hash(texto: string): string {
  return createHash("sha256").update(texto).digest("hex");
}

/** Id anônimo e estável do paciente para o GA4. */
function clienteDe(usuarioId: string): string {
  return hash(`bion:${usuarioId}`).slice(0, 32);
}

type PagamentoParaGoogle = {
  id: string;
  valor: number;
  consultaId: string | null;
  consulta: { pacienteId: string } | null;
  pedidoRenovacao: { pacienteId: string } | null;
};

/**
 * Purchase confirmado (webhook do Stripe). Idempotente: o `transaction_id` é
 * `compra_<pagamentoId>`, então reentrega não conta duas vezes. Nunca lança.
 */
export async function enviarCompraGoogle(pagamentoId: string): Promise<void> {
  try {
    if (!googleServidorConfigurado()) return;
    const medicao = idGa4(process.env.NEXT_PUBLIC_GA4_ID);
    const apiSecret = segredo();
    if (!medicao || !apiSecret) return;

    const pagamento = (await db.pagamento.findUnique({
      where: { id: pagamentoId },
      select: {
        id: true,
        valor: true,
        consultaId: true,
        consulta: { select: { pacienteId: true } },
        pedidoRenovacao: { select: { pacienteId: true } },
      },
    })) as PagamentoParaGoogle | null;
    if (!pagamento) return;

    const pacienteId = pagamento.consulta?.pacienteId ?? pagamento.pedidoRenovacao?.pacienteId ?? null;
    if (!pacienteId) return;

    const [paciente, origem] = await Promise.all([
      db.user.findUnique({
        where: { id: pacienteId },
        select: { id: true, email: true, perfilPaciente: { select: { telefone: true } } },
      }),
      db.origemAquisicao.findUnique({ where: { usuarioId: pacienteId } }),
    ]);
    if (!paciente || !origem?.consentimentoMarketing) return;
    if (ehContaDemo(paciente.id) || ehContaDemo(paciente.email)) return;

    const email = emailNormalizado(paciente.email);
    const telefone = telefoneNormalizado(paciente.perfilPaciente?.telefone);

    const corpo = corpoCompraGoogle({
      pagamentoId: pagamento.id,
      valor: pagamento.valor,
      clienteId: clienteDe(paciente.id),
      emailHash: email ? hash(email) : null,
      telefoneHash: telefone ? hash(telefone) : null,
      // gclid do último clique: é o que liga a compra à campanha do Google Ads,
      // desde que a conta do Ads esteja vinculada à propriedade GA4.
      gclid: origem.gclid,
      debug: process.env.GOOGLE_DEBUG === "1",
    });

    const resposta = await fetch(
      `${URL_COLETA}?measurement_id=${encodeURIComponent(medicao)}&api_secret=${encodeURIComponent(apiSecret)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!resposta.ok) {
      console.warn(`[google-mp] compra não enviada: HTTP ${resposta.status}`);
    }
  } catch (erro) {
    console.warn("[google-mp] compra não enviada:", erro instanceof Error ? erro.message : erro);
  }
}
