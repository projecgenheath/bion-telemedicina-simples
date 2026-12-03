/**
 * Filtro da consulta do paciente (G-15). Rodar:
 * node scripts/__t/consulta-do-paciente.teste.js (ou bun no arquivo .ts)
 */
import { consultaDoPaciente } from "./consulta-do-paciente";

let ok = 0;
let falhas = 0;
function eq(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}\n  obtido:   ${JSON.stringify(obtido)}\n  esperado: ${JSON.stringify(esperado)}`);
  }
}

const sessao = { id: "p1", nome: "Ana Maria Souza" };

eq(
  "mesmo id, nome diferente no snapshot: aparece",
  consultaDoPaciente({ paciente: "Ana Maria", pacienteId: "p1" }, sessao),
  true,
);
eq(
  "outro id: não aparece",
  consultaDoPaciente({ paciente: "Ana Maria Souza", pacienteId: "p2" }, sessao),
  false,
);
eq(
  "consulta legada sem id: cai no nome",
  consultaDoPaciente({ paciente: "Ana Maria Souza" }, sessao),
  true,
);
eq(
  "consulta legada com nome diferente: não aparece",
  consultaDoPaciente({ paciente: "Ana Maria" }, sessao),
  false,
);
eq(
  "sessão sem id (legado): compara pelo nome",
  consultaDoPaciente({ paciente: "Ana Maria", pacienteId: "p1" }, { nome: "Ana Maria" }),
  true,
);

console.log(`consulta-do-paciente: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);