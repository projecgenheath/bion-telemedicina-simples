/* ------------------------------------------------------------------ */
/* Reserva do horário enquanto o paciente paga (regras puras).          */
/* Testes: bun test ./src/lib/reserva-consulta-logica.teste.ts          */
/* ------------------------------------------------------------------ */

import { RESERVA_CONSULTA_MIN } from "@/lib/stripe-checkout-logica";

/**
 * Minutos de folga depois da reserva. A sessão do Stripe expira em 31 min
 * (expiracaoReservaSeg); o horário só volta a ficar livre depois disso, então
 * um pagamento atrasado nunca cai numa reserva já liberada.
 */
export const FOLGA_RESERVA_MIN = 2;

/** Instante a partir do qual a reserva conta como vencida. */
export function corteReserva(agora: Date): Date {
  return new Date(agora.getTime() - (RESERVA_CONSULTA_MIN + FOLGA_RESERVA_MIN) * 60_000);
}

/** A reserva criada neste instante já venceu? */
export function reservaVencida(createdAt: Date, agora: Date): boolean {
  return createdAt.getTime() <= corteReserva(agora).getTime();
}

/* ---------------- consulta agendada por captador ---------------- */

/** O paciente recebe o link de outra pessoa: tem mais tempo para pagar. */
export const PRAZO_CAPTADOR_MIN = 120;
/** O pagamento precisa sair até N minutos antes da consulta. */
export const ANTECEDENCIA_PAGAMENTO_CAPTADOR_MIN = 15;

export type ConsultaComPrazo = { createdAt: Date; dataInicio: Date; captadorId: string | null };

/**
 * Até quando a consulta pode ser paga (decisão do Alisson, 22/12/2026).
 *
 *  - Sem captador: 30 min depois do agendamento (RESERVA_CONSULTA_MIN).
 *  - De captador: o que vier primeiro entre 2 h depois do agendamento e
 *    15 min antes da consulta.
 *  - De captador em cima da hora (menos de 45 min até a consulta): o limite
 *    de 15 min antes daria menos que os 30 min de hoje, ou já teria passado.
 *    Valem os 30 min de sempre, sem nunca passar do início da consulta.
 */
export function prazoPagamento(c: ConsultaComPrazo): Date {
  const criado = c.createdAt.getTime();
  const inicio = c.dataInicio.getTime();
  const minimo = criado + RESERVA_CONSULTA_MIN * 60_000;
  if (!c.captadorId) return new Date(minimo);
  const limite = Math.min(criado + PRAZO_CAPTADOR_MIN * 60_000, inicio - ANTECEDENCIA_PAGAMENTO_CAPTADOR_MIN * 60_000);
  return new Date(Math.min(Math.max(limite, minimo), inicio));
}

/**
 * O mesmo prazo (+ folga) como filtro do banco, para o job que libera o
 * horário. O job só olha consulta que ainda não começou; por isso o teto "no
 * início da consulta" não aparece aqui. Um teste confere que os dois batem.
 */
export function filtroReservaVencida(agora: Date) {
  const antes = (min: number) => new Date(agora.getTime() - min * 60_000);
  return {
    // Os 30 min valem para todas (também são o mínimo do captador).
    createdAt: { lte: corteReserva(agora) },
    OR: [
      { captadorId: null },
      { createdAt: { lte: antes(PRAZO_CAPTADOR_MIN + FOLGA_RESERVA_MIN) } },
      { dataInicio: { lte: antes(FOLGA_RESERVA_MIN - ANTECEDENCIA_PAGAMENTO_CAPTADOR_MIN) } },
    ],
  };
}
