/**
 * Eventos de conversão enviados pelo servidor (API de Conversões).
 *
 * Só envia se o paciente aceitou a medição de anúncios. O cadastro já grava
 * o consentimento na OrigemAquisicao; a compra consulta esse registro.
 *
 * Os dois eventos usam o MESMO id do navegador:
 * - cadastro: `metaEventId` gerado no formulário e reenviado no corpo;
 * - compra: `compra_<pagamentoId>`, igual ao da tela de sucesso.
 */

import { db } from "@/lib/db";
import { ehContaDemo } from "@/lib/contas-demo";
import {
  dadosDoUsuarioMeta,
  enviarEventoMeta,
  fbcDeFbclid,
  idEventoMetaValido,
  metaCapiConfigurada,
} from "./meta-capi";

function urlDoApp(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://bion-telemedicina-simples.vercel.app").replace(/\/+$/, "");
}

export type EntradaCadastroMeta = {
  usuarioId: string;
  nome: string;
  email: string;
  telefone: string | null;
  eventId: string | null;
  ip: string | null;
  userAgent: string | null;
  fbclid: string | null;
  fbclidEm: number | null;
  origemUrl?: string | null;
};

/** CompleteRegistration do cadastro de paciente. Nunca lança. */
export async function enviarCadastroMeta(entrada: EntradaCadastroMeta): Promise<void> {
  try {
    if (!metaCapiConfigurada()) return;
    if (ehContaDemo(entrada.usuarioId) || ehContaDemo(entrada.email)) return;
    const eventId =
      idEventoMetaValido(entrada.eventId) ??
      `cadastro_${entrada.usuarioId}`;
    await enviarEventoMeta({
      nome: "CompleteRegistration",
      eventId,
      conteudo: "Cadastro de paciente",
      urlOrigem: entrada.origemUrl ? `${urlDoApp()}${entrada.origemUrl}` : `${urlDoApp()}/entrar`,
      usuario: dadosDoUsuarioMeta({
        email: entrada.email,
        telefone: entrada.telefone,
        usuarioId: entrada.usuarioId,
        ip: entrada.ip,
        userAgent: entrada.userAgent,
        fbc: fbcDeFbclid(entrada.fbclid, entrada.fbclidEm),
      }),
    });
  } catch (erro) {
    console.warn("[meta-capi] cadastro não enviado:", erro instanceof Error ? erro.message : erro);
  }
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

    const caminho = pagamento.consultaId
      ? `/pagamento/sucesso?consulta=${encodeURIComponent(pagamento.consultaId)}`
      : `/pagamento/sucesso?tipo=renovacao`;
    await enviarEventoMeta({
      nome: "Purchase",
      eventId: `compra_${pagamento.id}`,
      valor: pagamento.valor,
      moeda: "BRL",
      conteudo: pagamento.consultaId ? "Consulta BION" : "Renovação de receita",
      urlOrigem: `${urlDoApp()}${caminho}`,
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