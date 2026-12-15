/**
 * Testes do que a API de Conversões da Meta envia na compra.
 * Rodar: bun --conditions=react-server src/lib/server/meta-conversoes.teste.ts
 *
 * Pedido de 15/12/2026: content_name sempre "Consulta BION" (nunca "Renovação
 * de receita") e event_source_url só com a origem + /pagamento/sucesso.
 */
import { readFileSync } from "node:fs";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHA ${nome}: obtido ${JSON.stringify(obtido)} - esperado ${JSON.stringify(esperado)}`);
  }
}

const semComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const fonte = semComentarios(readFileSync("src/lib/server/meta-conversoes.ts", "utf8"));
const compra = fonte.slice(fonte.indexOf("export async function enviarCompraMeta"));

igual("compra manda content_name fixo Consulta BION", /conteudo:\s*"Consulta BION"/.test(compra), true);
igual("compra sem 'Renovação de receita'", /renova[cç][aã]o de receita/i.test(compra), false);
igual("arquivo da Meta sem 'receita'", /receita/i.test(fonte), false);
igual("event_source_url da compra sem query string", /urlOrigem:\s*`\$\{urlDoApp\(\)\}\/pagamento\/sucesso`/.test(compra), true);
igual("event_source_url da compra sem '?'", /urlOrigem:[^\n]*\?/.test(compra), false);

// Pixel do navegador: Purchase também usa o rótulo genérico.
const status = semComentarios(readFileSync("src/components/bion/paciente/StatusPagamentoStripe.tsx", "utf8"));
igual("Purchase do navegador com Consulta BION", /content_name:\s*"Consulta BION"/.test(status), true);

// Google: a compra ao Measurement Protocol não leva rótulo nenhum.
const google = semComentarios(readFileSync("src/lib/aquisicao/google-logica.ts", "utf8"));
igual("Google sem content_name", /content_name/.test(google), false);
igual("Google sem 'receita'", /receita/i.test(google), false);

// Cadastro (CompleteRegistration) pelo servidor: só origem + /entrar, sem parâmetros.
const cadastro = fonte.slice(fonte.indexOf("export async function enviarCadastroMeta"), fonte.indexOf("export async function enviarCompraMeta"));
igual("cadastro manda event_source_url origem + /entrar", cadastro.includes("urlOrigem: " + String.fromCharCode(96) + "${urlDoApp()}/entrar" + String.fromCharCode(96)), true);
igual("cadastro não usa a página de entrada guardada (landing)", /landing|origemUrl/.test(cadastro), false);
igual("cadastro sem '?' no event_source_url", /urlOrigem:[^\n]*\?/.test(cadastro), false);
const registro = semComentarios(readFileSync("src/app/api/auth/registro/route.ts", "utf8"));
igual("rota de cadastro não passa a página de entrada para a Meta", /origemUrl|landing/.test(registro), false);

console.log(`meta-conversoes: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
