/**
 * Testes do consentimento de medição (lib/aquisicao/consentimento.ts).
 * Rodar: bun test ./src/lib/aquisicao/consentimento.teste.ts
 */
import {
  CHAVE_CONSENTIMENTO,
  VERSAO_CONSENTIMENTO,
  consentimentoMarketingAtivo,
  lerConsentimentoMarketing,
  salvarConsentimentoMarketing,
} from "./consentimento";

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

// Ambiente de teste sem navegador: exercita o caminho "sem storage".
igual("sem storage, não lê", lerConsentimentoMarketing(), null);
igual("sem storage, não está ativo", consentimentoMarketingAtivo(), false);
igual("salvar sem storage devolve a escolha", salvarConsentimentoMarketing(true, 1000).aceito, true);
igual("versão atual", salvarConsentimentoMarketing(false, 2000).versao, VERSAO_CONSENTIMENTO);
igual("chave estável", CHAVE_CONSENTIMENTO, "bion-consentimento-marketing");

// Simula o navegador para testar leitura/gravação de verdade.
const memoria = new Map<string, string>();
const storage = {
  getItem: (k: string) => memoria.get(k) ?? null,
  setItem: (k: string, v: string) => void memoria.set(k, v),
  removeItem: (k: string) => void memoria.delete(k),
};
(globalThis as unknown as { window?: unknown }).window = {
  localStorage: storage,
  dispatchEvent: () => true,
};

igual("nada salvo", lerConsentimentoMarketing(), null);
salvarConsentimentoMarketing(true, 3000);
igual("aceite lido", consentimentoMarketingAtivo(), true);
igual("aceite tem a versão vigente", lerConsentimentoMarketing()?.versao, VERSAO_CONSENTIMENTO);
salvarConsentimentoMarketing(false, 4000);
igual("recusa desliga", consentimentoMarketingAtivo(), false);
igual("recusa fica registrada", lerConsentimentoMarketing()?.aceito, false);

memoria.set(CHAVE_CONSENTIMENTO, JSON.stringify({ versao: "2020-01-01", aceito: true, em: 1 }));
igual("versão antiga pede de novo", lerConsentimentoMarketing(), null);
memoria.set(CHAVE_CONSENTIMENTO, "{quebrado");
igual("json quebrado é ignorado", lerConsentimentoMarketing(), null);

delete (globalThis as unknown as { window?: unknown }).window;

if (falhas) {
  console.log(`${falhas} falha(s), ${ok} teste(s) ok`);
  process.exit(1);
}
console.log(`${ok} testes ok`);