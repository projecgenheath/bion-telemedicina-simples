/**
 * Testes das contas de demonstração (lib/contas-demo.ts).
 * Rodar: bun test ./src/lib/contas-demo.teste.ts
 */
import { EMAILS_DEMO, IDS_DEMO, ehContaDemo, foraDemo } from "./contas-demo";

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

igual("médico demo pelo id", ehContaDemo("demomedico000000000000001"), true);
igual("paciente demo pelo id", ehContaDemo("demopaciente0000000000001"), true);
igual("admin demo pelo id", ehContaDemo("demoadmin0000000000000001"), true);
igual("demo pelo e-mail", ehContaDemo("medico.demo@bion.app"), true);
igual("e-mail com maiúsculas/espaços", ehContaDemo("  Paciente.Demo@Bion.App "), true);
igual("conta real", ehContaDemo("paciente123"), false);
igual("vazio", ehContaDemo(""), false);
igual("nulo", ehContaDemo(null), false);
igual("undefined", ehContaDemo(undefined), false);
igual("id parecido não é demo", ehContaDemo("demopaciente0000000000002"), false);

const filtro = foraDemo();
igual("filtro esconde todos os ids demo", filtro.id.notIn.length, IDS_DEMO.length);
igual("filtro leva os três ids", [...filtro.id.notIn].sort(), [...IDS_DEMO].sort());
igual("emails demo cobrem os ids", EMAILS_DEMO.length, IDS_DEMO.length);

// O filtro devolve uma cópia: ninguém altera a lista global sem querer.
filtro.id.notIn.push("x");
igual("lista global intacta", IDS_DEMO.includes("x"), false);

console.log(`${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);