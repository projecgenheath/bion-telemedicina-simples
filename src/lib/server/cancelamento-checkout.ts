import "server-only";
import { db } from "@/lib/db";
import { gatewayCheckout, type GatewayCheckout } from "@/lib/server/gateway-pagamento";

/**
 * N-01: consulta NÃO paga cancelada → expira a sessão de checkout Stripe
 * ainda aberta, para o paciente não conseguir pagar uma consulta que não
 * existe mais. Melhor esforço: nunca lança e nunca desfaz o cancelamento.
 * Se o expire falhar (rede, sessão já paga), o webhook confirma e o
 * pagamento é reembolsado integralmente (confirmarPagamentoSeMudou).
 *
 * Conta da sessão: na cobrança DIRETA ela vive na conta do médico
 * (Pagamento.stripeContaMedico); nos modos destino/plataforma, na conta da
 * plataforma — e no destino a marca stripeContaMedico também vem preenchida.
 * Como o modo pode ter mudado desde o checkout, tenta a conta do médico (se
 * houver) e, se falhar, a da plataforma. Expire na conta errada só falha.
 * Devolve true só quando o gateway confirmou a expiração.
 */
export async function expirarCheckoutDaConsultaCancelada(
  consultaId: string,
  gateway: Pick<GatewayCheckout, "expirarSessao"> = gatewayCheckout(),
): Promise<boolean> {
  try {
    const pagamento = await db.pagamento.findUnique({
      where: { consultaId },
      select: { status: true, stripeCheckoutSessionId: true, stripeContaMedico: true },
    });
    if (!pagamento || pagamento.status !== "pendente" || !pagamento.stripeCheckoutSessionId) return false;
    const sessao = pagamento.stripeCheckoutSessionId;
    if (pagamento.stripeContaMedico && (await gateway.expirarSessao(sessao, pagamento.stripeContaMedico))) return true;
    return await gateway.expirarSessao(sessao, null);
  } catch {
    return false; // Ignorado de propósito: o reembolso no webhook cobre o pagamento tardio.
  }
}
