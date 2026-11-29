/**
 * Testes de remarcacao-polling.ts (B-03: reserva que sumiu não trava o polling).
 * Rodar: bun src/components/bion/paciente/remarcacao-polling.teste.ts
 */
import { acaoDoPollingRemarcacao } from "./remarcacao-polling";

let ok = 0;
let falhas = 0;
function eq(nome: string, a: unknown, b: unknown) {
  if (JSON.stringify(a) === JSON.stringify(b)) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}\n  obtido:   ${JSON.stringify(a)}\n  esperado: ${JSON.stringify(b)}`);
  }
}

const TERMINAIS = ["aprovada", "expirada", "cancelada", "falhou"];

// O bug: 200 { remarcacao: null } era ignorado e o polling seguia para sempre.
eq("reserva que sumiu (null) é terminal", acaoDoPollingRemarcacao(null, TERMINAIS), "reserva_liberada");
// Falha transitória não pode encerrar o acompanhamento.
eq("falha de rede (undefined) segue tentando", acaoDoPollingRemarcacao(undefined, TERMINAIS), "seguir");
eq("pendente segue", acaoDoPollingRemarcacao({ status: "pendente" }, TERMINAIS), "seguir");
eq("status desconhecido segue", acaoDoPollingRemarcacao({ status: "novo_status" }, TERMINAIS), "seguir");
for (const s of TERMINAIS) {
  eq(`${s} para o polling`, acaoDoPollingRemarcacao({ status: s }, TERMINAIS), "parar");
}

console.log(`remarcacao-polling: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);