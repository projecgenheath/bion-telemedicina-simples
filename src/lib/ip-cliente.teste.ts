/**
 * IP do cliente atrás da Vercel. Rodar: bun src/lib/ip-cliente.teste.ts
 */
import { ipDosCabecalhos } from "./ip-cliente";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  if (obtido === esperado) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}\n  obtido: ${JSON.stringify(obtido)}\n  esperado: ${JSON.stringify(esperado)}`);
  }
}

function ler(mapa: Record<string, string | null>) {
  return (nome: string) => mapa[nome] ?? null;
}

igual("prefere x-real-ip mesmo com XFF forjado na frente", ipDosCabecalhos(ler({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9, 1.2.3.4" })), "1.2.3.4");
igual("x-real-ip com espaços", ipDosCabecalhos(ler({ "x-real-ip": "  1.2.3.4  ", "x-forwarded-for": "9.9.9.9" })), "1.2.3.4");
igual("sem x-real-ip usa o último salto do XFF", ipDosCabecalhos(ler({ "x-real-ip": null, "x-forwarded-for": "9.9.9.9, 8.8.8.8, 1.2.3.4" })), "1.2.3.4");
igual("XFF de um salto só", ipDosCabecalhos(ler({ "x-forwarded-for": "1.2.3.4" })), "1.2.3.4");
igual("x-real-ip em branco cai no último XFF", ipDosCabecalhos(ler({ "x-real-ip": "   ", "x-forwarded-for": "9.9.9.9, 1.2.3.4" })), "1.2.3.4");
igual("sem cabeçalho é desconhecido", ipDosCabecalhos(ler({})), "desconhecido");
igual("XFF vazio é desconhecido", ipDosCabecalhos(ler({ "x-forwarded-for": " , " })), "desconhecido");

console.log(`ip-cliente: ${ok} ok, ${falhas} falhas`);
if (falhas > 0) process.exit(1);
