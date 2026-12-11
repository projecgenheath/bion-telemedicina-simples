/**
 * Testes da reserva do horário sem pagamento (lib/reserva-consulta-logica.ts).
 * Rodar: bun test ./src/lib/reserva-consulta-logica.teste.ts
 */
import { RESERVA_CONSULTA_MIN, expiracaoReservaSeg } from "./stripe-checkout-logica";
import { FOLGA_RESERVA_MIN, corteReserva, reservaVencida } from "./reserva-consulta-logica";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const a = JSON.stringify(obtido);
  const b = JSON.stringify(esperado);
  if (a === b) ok++;
  else {
    falhas++;
    console.log(`FALHA ${nome}: obtido ${a} - esperado ${b}`);
  }
}

const AGORA = new Date("2026-12-11T15:00:00.000Z");
const min = (m: number) => new Date(AGORA.getTime() - m * 60_000);

// O corte fica depois da reserva: o horário só cai quando o Stripe já expirou.
igual("folga menor que a reserva", FOLGA_RESERVA_MIN < RESERVA_CONSULTA_MIN, true);
igual("corte = reserva + folga", corteReserva(AGORA).toISOString(), min(RESERVA_CONSULTA_MIN + FOLGA_RESERVA_MIN).toISOString());

// Limites
igual("no limite já venceu", reservaVencida(min(RESERVA_CONSULTA_MIN + FOLGA_RESERVA_MIN), AGORA), true);
igual("um segundo antes não venceu", reservaVencida(new Date(min(RESERVA_CONSULTA_MIN + FOLGA_RESERVA_MIN).getTime() + 1000), AGORA), false);
igual("recém-criada não venceu", reservaVencida(min(1), AGORA), false);
igual("vencida há uma hora", reservaVencida(min(60), AGORA), true);

// A sessão do Stripe (31 min) expira antes de o horário ser liberado (32 min):
// um pagamento aprovado no fim da sessão nunca encontra a reserva já liberada.
const criada = AGORA.getTime();
igual("sessão dura 31 min", Math.round((expiracaoReservaSeg(criada) * 1000 - criada) / 60_000), 31);
igual(
  "sessão expira antes do horário ser liberado",
  expiracaoReservaSeg(criada) * 1000 < criada + (RESERVA_CONSULTA_MIN + FOLGA_RESERVA_MIN) * 60_000,
  true,
);

console.log(`${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);