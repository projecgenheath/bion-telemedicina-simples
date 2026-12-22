/**
 * Eventos de conversão enviados pelo servidor (API de Conversões).
 *
 * Só envia se o paciente aceitou a medição de anúncios. O cadastro já grava
 * o consentimento na OrigemAquisicao; a compra consulta esse registro.
 *
 * Só a compra: usa o MESMO id do navegador, `compra_<pagamentoId>`, igual ao da
 * tela de sucesso. O cadastro é feito em /entrar, que não tem medição de
 * anúncios (22/12/2026), e por isso não envia nada à Meta.
 */

import { db } from "@/lib/db";
import { ehContaDemo } from "@/lib/contas-demo";
import {
  dadosDoUsuarioMeta,
  enviarEventoMeta,
  fbcDeFbclid,
  metaCapiConfigurada,
} from "./meta-capi";

function urlDoApp(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://bionsaude.app").replace(/\/+$/, "");
}

type PagamentoParaMeta = {
  id: string;
  valor: number;
  consultaId: string | null;
  consulta: { pacienteId: string } | null;
  pedidoRenovacao: { pacienteId: string } | null;
};

/** Purchase confirmado (webhook do Stripe). Idempotente pelo event_id. Nunca lança. */
export async function enviarCompraMeta(pagamentoId: string): Promise<void> {
  try {
    if (!metaCapiConfigurada()) return;
    const pagamento = (await db.pagamento.findUnique({
      where: { id: pagamentoId },
      select: {
        id: true,
        valor: true,
        consultaId: true,
        consulta: { select: { pacienteId: true } },
        pedidoRenovacao: { select: { pacienteId: true } },
      },
    })) as PagamentoParaMeta | null;
    if (!pagamento) return;
    const pacienteId = pagamento.consulta?.pacienteId ?? pagamento.pedidoRenovacao?.pacienteId ?? null;
    if (!pacienteId) return;

    const [paciente, origem] = await Promise.all([
      db.user.findUnique({
        where: { id: pacienteId },
        select: { id: true, nome: true, email: true, perfilPaciente: { select: { telefone: true } } },
      }),
      db.origemAquisicao.findUnique({ where: { usuarioId: pacienteId } }),
    ]);
    if (!paciente || !origem?.consentimentoMarketing) return;
    if (ehContaDemo(paciente.id) || ehContaDemo(paciente.email)) return;

    await enviarEventoMeta({
      nome: "Purchase",
      eventId: `compra_${pagamento.id}`,
      valor: pagamento.valor,
      moeda: "BRL",
      // Sempre o mesmo rótulo genérico: não revela o tipo de atendimento.
      conteudo: "Consulta BION",
      // Só a origem + /pagamento/sucesso, sem parâmetros da URL.
      urlOrigem: `${urlDoApp()}/pagamento/sucesso`,
      usuario: dadosDoUsuarioMeta({
        email: paciente.email,
        telefone: paciente.perfilPaciente?.telefone ?? null,
        usuarioId: paciente.id,
        fbc: fbcDeFbclid(origem.fbclid, origem.primeiroEm),
      }),
    });
  } catch (erro) {
    console.warn("[meta-capi] compra não enviada:", erro instanceof Error ? erro.message : erro);
  }
}