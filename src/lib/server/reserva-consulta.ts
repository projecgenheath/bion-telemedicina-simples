import "server-only";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { gatewayCheckout } from "@/lib/server/gateway-pagamento";
import { RESERVA_CONSULTA_MIN } from "@/lib/stripe-checkout-logica";
import { corteReserva } from "@/lib/reserva-consulta-logica";
import { quandoClinica } from "@/lib/server/fuso";

/**
 * Reserva do horário enquanto o paciente paga.
 *
 * Agendar cria a consulta em "em_espera", e esse status ocupa o horário
 * (STATUS_LIBERAM_HORARIO, financeiro.ts). Sem prazo, quem desistia no meio
 * do cartão travava o horário para sempre. Aqui o horário volta a ficar livre
 * depois de RESERVA_CONSULTA_MIN (+ folga para a sessão do Stripe expirar
 * antes): o pagamento atrasado nunca cai numa reserva já liberada.
 */

/** Quantas reservas cada rodada do job libera (o toque roda a cada minuto). */
export const MAX_RESERVAS_POR_RODADA = 10;

/**
 * Orçamento da liberação dentro do toque (que tem 7 s no total). Passou disso,
 * para nesta rodada e continua no minuto seguinte — nada fica perdido.
 */
export const ORCAMENTO_RESERVAS_MS = 2_000;

export const MOTIVO_RESERVA_EXPIRADA = "Reserva expirada sem pagamento — horário liberado";

export type ResultadoReservas = { liberadas: number; sessoesExpiradas: number };

/**
 * Cancela as consultas em_espera sem pagamento cujo prazo de reserva venceu e
 * avisa paciente e médico. Idempotente: o UPDATE é condicionado a
 * status/pago, então duas rodadas no mesmo minuto não cancelam duas vezes.
 */
export async function liberarReservasVencidas(
  agora: Date = new Date(),
  limite: number = MAX_RESERVAS_POR_RODADA,
): Promise<ResultadoReservas> {
  const vencidas = await db.consulta.findMany({
    where: {
      status: "em_espera",
      pago: false,
      createdAt: { lte: corteReserva(agora) },
      // Consulta que já começou não é reserva: o fluxo de falta cuida dela.
      dataInicio: { gt: agora },
      // Pagamento já confirmado (mesmo com a consulta ainda em_espera por uma
      // fração de segundo) nunca é cancelado por este job.
      OR: [
        { pagamento: { is: null } },
        { pagamento: { is: { status: { not: "confirmado" } } } },
      ],
    },
    select: {
      id: true,
      pacienteId: true,
      medicoId: true,
      especialidade: true,
      dataInicio: true,
      medico: { select: { nome: true } },
      pagamento: {
        select: { id: true, status: true, stripeCheckoutSessionId: true, stripeContaMedico: true },
      },
    },
    orderBy: { createdAt: "asc" },
    take: limite,
  });

  const r: ResultadoReservas = { liberadas: 0, sessoesExpiradas: 0 };
  const gateway = gatewayCheckout();
  const t0 = Date.now();

  for (const c of vencidas) {
    if (Date.now() - t0 > ORCAMENTO_RESERVAS_MS) break;
    const sessao = c.pagamento?.stripeCheckoutSessionId ?? null;
    if (sessao) {
      const s = await gateway.lerSessao(sessao, c.pagamento?.stripeContaMedico ?? null);
      // Não deu para falar com o Stripe agora: NÃO cancela às cegas — a sessão
      // pode estar aberta e pagável. Tenta de novo no minuto seguinte.
      if (!s) continue;
      // Pagamento já concluído no Stripe: o webhook confirma a consulta.
      if (s.status === "complete") continue;
      // Sessão ainda aberta: fecha antes de cancelar. Se o Stripe não deixar
      // (corrida com o pagamento), tenta de novo no minuto seguinte.
      if (s.status === "open" && !(await gateway.expirarSessao(sessao, c.pagamento?.stripeContaMedico ?? null))) {
        continue;
      }
      if (s.status === "open") r.sessoesExpiradas++;
    }

    const u = await db.consulta.updateMany({
      where: { id: c.id, status: "em_espera", pago: false },
      data: { status: "cancelada", motivoCancelamento: MOTIVO_RESERVA_EXPIRADA },
    });
    if (u.count !== 1) continue;
    r.liberadas++;

    if (c.pagamento?.id) {
      await db.pagamento.updateMany({
        where: { id: c.pagamento.id, status: "pendente" },
        data: { status: "falhou" },
      });
    }

    await db.notificacao.create({
      data: {
        tipo: "agenda",
        titulo: "Reserva expirada",
        texto: `O horário de ${c.especialidade} com ${c.medico.nome} em ${quandoClinica(c.dataInicio)} foi liberado porque o pagamento não foi concluído em ${RESERVA_CONSULTA_MIN} minutos. Escolha outro horário quando quiser.`,
        usuarioId: c.pacienteId,
      },
    });
    await db.notificacao.create({
      data: {
        tipo: "agenda",
        titulo: "Horário liberado",
        texto: `A reserva de ${c.especialidade} em ${quandoClinica(c.dataInicio)} foi liberada: o paciente não concluiu o pagamento. O horário voltou para a sua agenda.`,
        usuarioId: c.medicoId,
      },
    });
    await registrarAudit(null, {
      acao: "CONSULTA_RESERVA_EXPIRADA",
      categoria: "consulta",
      entidade: "consulta",
      entidadeId: c.id,
      detalhes: `Reserva sem pagamento liberada depois de ${RESERVA_CONSULTA_MIN} min (${c.especialidade}, ${c.medico.nome})`,
    });
  }

  return r;
}