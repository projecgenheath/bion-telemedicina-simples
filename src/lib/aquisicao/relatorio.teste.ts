/**
 * Testes do relatório de aquisição (lib/aquisicao/relatorio.ts).
 * Rodar: bun test ./src/lib/aquisicao/relatorio.teste.ts
 */
import { agruparAquisicao, type RegistroAquisicao } from "./relatorio";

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

const registros: RegistroAquisicao[] = [
  { campanha: "dez-consulta", origem: "meta", midia: "cpc", criadoEm: 1000, consultasPagas: 1, receita: 89 },
  { campanha: "dez-consulta", origem: "meta", midia: "cpc", criadoEm: 2000, consultasPagas: 0, receita: 0 },
  { campanha: null, origem: "google.com", midia: null, criadoEm: 3000, consultasPagas: 2, receita: 178 },
  { campanha: null, origem: null, midia: null, criadoEm: 4000, consultasPagas: 0, receita: 0 },
];

const r = agruparAquisicao(registros);
igual("total de cadastros", r.totalCadastros, 4);
igual("pacientes que pagaram", r.totalPagos, 2);
igual("receita total", r.totalReceita, 267);
igual("três linhas", r.linhas.length, 3);
igual("ordenado por receita", r.linhas[0].rotulo, "google.com (sem campanha)");
igual("campanha soma dois cadastros", r.linhas.find((l) => l.rotulo === "dez-consulta")?.cadastros, 2);
igual("campanha conta um pagante", r.linhas.find((l) => l.rotulo === "dez-consulta")?.pagos, 1);
igual("sem campanha nem origem vira direto", r.linhas.some((l) => l.rotulo === "Direto / sem campanha"), true);
igual("último cadastro da campanha", r.linhas.find((l) => l.rotulo === "dez-consulta")?.ultimoCadastro, 2000);
igual("vazio não quebra", agruparAquisicao([]), { linhas: [], totalCadastros: 0, totalPagos: 0, totalReceita: 0 });
igual("receita inválida não contamina", agruparAquisicao([{ campanha: "x", origem: null, midia: null, criadoEm: 1, consultasPagas: 0, receita: Number.NaN }]).totalReceita, 0);

if (falhas) {
  console.log(`${falhas} falha(s), ${ok} teste(s) ok`);
  process.exit(1);
}
console.log(`${ok} testes ok`);