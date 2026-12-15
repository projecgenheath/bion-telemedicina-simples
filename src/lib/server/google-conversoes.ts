/**
 * Conversão de compra enviada pelo servidor (GA4 Measurement Protocol).
 *
 * É o equivalente Google do que a API de Conversões faz para a Meta: cobre
 * quem paga e fecha a aba antes de a tela de sucesso carregar. Só envia quando
 * o paciente aceitou a medição (o registro de consentimento está na
 * `OrigemAquisicao`), quando `NEXT_PUBLIC_GA4_ID` + `GA4_API_SECRET` existem e
 * quando há um `gclid` guardado.
 *
 * Pedido do Alisson (15/12/2026): o que vai para o Google é SOMENTE o `gclid`.
 * Não vai valor, moeda, e-mail, telefone (nem em hash) nem outro dado do
 * usuário. O `client_id` exigido pelo Measurement Protocol é aleatório e novo
 * a cada envio, sem ligação com o paciente.
 */

import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { ehContaDemo } from "@/lib/contas-demo";
import { idGa4, corpoCompraGoogle } from "@/lib/aquisicao/google-logica";

const URL_COLETA = "https://www.google-analytics.com/mp/collect";

function segredo(): string | null {
  return process.env.GA4_API_SECRET?.trim() || null;
}

/** Medição pelo servidor ligada? Sem GA4 ou sem segredo, nada sai. */
export function googleServidorConfigurado(): boolean {
  return Boolean(idGa4(process.env.NEXT_PUBLIC_GA4_ID) && segredo());
}

/** Id aleatório, sem relação com o paciente, só porque o GA4 exige um `client_id`. */
function clienteAleatorio(): string {
  return randomUUID().replace(/-/g, "").slice(0, 20) + "." + Math.floor(Date.now() / 1000);
}

type PagamentoParaGoogle = {
  id: string;
  consultaId: string | null;
  consulta: { pacienteId: string } | null;
  pedidoRenovacao: { pacienteId: string } | null;
};

/**
 * Purchase confirmado (webhook do Stripe). O webhook só chama esta função
 * quando o pagamento muda para confirmado, então não há envio repetido.
 * Sem `gclid` não há o que enviar. Nunca lança.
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
        select: { id: true, email: true },
      }),
      db.origemAquisicao.findUnique({ where: { usuarioId: pacienteId } }),
    ]);
    if (!paciente || !origem?.consentimentoMarketing) return;
    if (ehContaDemo(paciente.id) || ehContaDemo(paciente.email)) return;
    // Só o gclid. Sem ele, nada é enviado.
    if (!origem.gclid) return;

    const corpo = corpoCompraGoogle({
      clienteId: clienteAleatorio(),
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
