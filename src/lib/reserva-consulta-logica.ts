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