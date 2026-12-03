/**
 * M-41: dia + hora do retorno no fuso da clínica, sem "-03:00" fixo.
 * Rodar: bun src/components/bion/paciente/instante-clinica.teste.ts
 */
import { instanteDeHorarioClinica } from "./instante-clinica";

let ok = 0;
let falhas = 0;
function eq(nome: string, a: unknown, b: unknown) {
  if (JSON.stringify(a) === JSON.stringify(b)) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}\n  obtido:   ${JSON.stringify(a)}\n  esperado: ${JSON.stringify(b)}`);
  }
}

// 04/11/2026 14:00 em São Paulo (UTC-3) = 17:00 UTC.
eq("14h em SP", instanteDeHorarioClinica("2026-11-04", "14:00")?.toISOString(), "2026-11-04T17:00:00.000Z");
// 23:30 em SP ainda é o mesmo dia em UTC.
eq("23h30 em SP", instanteDeHorarioClinica("2026-11-04", "23:30")?.toISOString(), "2026-11-05T02:30:00.000Z");
// Virada do dia: 00:00 em SP = 03:00 UTC.
eq("0h em SP", instanteDeHorarioClinica("2026-11-05", "00:00")?.toISOString(), "2026-11-05T03:00:00.000Z");
eq("hora sem minuto", instanteDeHorarioClinica("2026-11-04", "9")?.toISOString(), "2026-11-04T12:00:00.000Z");
eq("dia inválido", instanteDeHorarioClinica("", "14:00"), null);
eq("hora inválida", instanteDeHorarioClinica("2026-11-04", ""), null);

console.log(`instante-clinica: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);