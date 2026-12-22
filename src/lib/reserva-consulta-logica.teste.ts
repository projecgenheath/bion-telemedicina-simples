/**
 * Testes da reserva do horário sem pagamento (lib/reserva-consulta-logica.ts).
 * Rodar: bun test ./src/lib/reserva-consulta-logica.teste.ts
 */
import { RESERVA_CONSULTA_MIN, expiracaoReservaSeg } from "./stripe-checkout-logica";
import { FOLGA_RESERVA_MIN, corteReserva, filtroReservaVencida, prazoPagamento, reservaVencida } from "./reserva-consulta-logica";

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

// Prazo de pagamento: minutos depois do agendamento.
const prazo = (inicioEmMin: number, captadorId: string | null) => {
  const c = { createdAt: AGORA, dataInicio: new Date(AGORA.getTime() + inicioEmMin * 60_000), captadorId };
  return (prazoPagamento(c).getTime() - AGORA.getTime()) / 60_000;
};
const DIA_SEGUINTE = 24 * 60;
igual("normal, dia seguinte: 30 min", prazo(DIA_SEGUINTE, null), 30);
igual("normal, daqui a 1 h: 30 min", prazo(60, null), 30);
igual("captador, dia seguinte: 2 h", prazo(DIA_SEGUINTE, "cap"), 120);
igual("captador, daqui a 1 h: 45 min (15 antes da consulta)", prazo(60, "cap"), 45);
igual("captador, daqui a 2h15: os dois limites empatam em 2 h", prazo(135, "cap"), 120);
igual("captador, daqui a 2 h: 1h45", prazo(120, "cap"), 105);
igual("captador, daqui a 45 min: 30 min", prazo(45, "cap"), 30);
igual("captador, daqui a 35 min: mantém o mínimo de 30 min", prazo(35, "cap"), 30);
igual("captador, daqui a 10 min: nunca passa do início", prazo(10, "cap"), 10);

// O filtro do job e a conta mostrada ao paciente não podem divergir.
type Filtro = ReturnType<typeof filtroReservaVencida>;
const passa = (f: Filtro, c: { createdAt: Date; dataInicio: Date; captadorId: string | null }) =>
  c.createdAt <= f.createdAt.lte &&
  f.OR.some((o) => {
    if ("captadorId" in o) return c.captadorId === null;
    if ("createdAt" in o && o.createdAt) return c.createdAt <= o.createdAt.lte;
    return "dataInicio" in o && !!o.dataInicio && c.dataInicio <= o.dataInicio.lte;
  });
let divergencias = 0;
for (const captadorId of [null, "cap"]) {
  for (let criadaHa = 0; criadaHa <= 200; criadaHa++) {
    for (let faltam = 1; faltam <= 200; faltam++) {
      const c = { createdAt: min(criadaHa), dataInicio: min(-faltam), captadorId };
      const venceu = prazoPagamento(c).getTime() + FOLGA_RESERVA_MIN * 60_000 <= AGORA.getTime();
      if (venceu !== passa(filtroReservaVencida(AGORA), c)) divergencias++;
    }
  }
}
igual("filtro do job = prazo + folga", divergencias, 0);

console.log(`${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);