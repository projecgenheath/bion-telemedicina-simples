/**
 * Testes da leitura do preço digitado (PrecoSheet).
 * Rodar: bun src/components/bion/medico/sheets/preco.teste.ts
 *
 * O caso que motivou: "1.500" (milhar, sem centavos) era lido como 1,5 e
 * salvava a consulta a R$ 1,50.
 */
import { lerValorReais } from "./preco-valor";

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

igual("milhar sem centavos", lerValorReais("1.500"), 1500);
igual("milhar grande", lerValorReais("12.500"), 12500);
igual("milhar com centavos", lerValorReais("1.234,56"), 1234.56);
igual("vírgula simples", lerValorReais("150,50"), 150.5);
igual("decimal com ponto", lerValorReais("1234.56"), 1234.56);
igual("decimal curto", lerValorReais("12.50"), 12.5);
igual("inteiro", lerValorReais("150"), 150);
igual("com R$", lerValorReais("R$ 150,50"), 150.5);
igual("com espaço", lerValorReais(" 1.500 "), 1500);
igual("vazio", Number.isNaN(lerValorReais("")), true);
igual("texto", Number.isNaN(lerValorReais("abc")), true);
igual("vírgula dupla", Number.isNaN(lerValorReais("1,5,0")), true);
igual("negativo", Number.isNaN(lerValorReais("-10")), true);

console.log(`\n${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);