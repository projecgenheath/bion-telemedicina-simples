/**
 * Testes da leitura de peso/altura da ficha (G-02 da auditoria).
 * Rodar: bun src/components/bion/medico/ficha-numeros.teste.ts
 */
import { numeroOuNull } from "./ficha-numeros";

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

igual("número", numeroOuNull(72), 72);
igual("decimal", numeroOuNull(72.5), 72.5);
igual("string inteira (como vem do banco)", numeroOuNull("72"), 72);
igual("string com vírgula", numeroOuNull("72,5"), 72.5);
igual("string com espaços", numeroOuNull(" 1,68 "), 1.68);
igual("string vazia", numeroOuNull(""), null);
igual("só espaço", numeroOuNull("   "), null);
igual("texto", numeroOuNull("abc"), null);
igual("null", numeroOuNull(null), null);
igual("undefined", numeroOuNull(undefined), null);
igual("NaN", numeroOuNull(Number.NaN), null);
igual("Infinity", numeroOuNull(Number.POSITIVE_INFINITY), null);
igual("booleano", numeroOuNull(true), null);

console.log(`\n${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);