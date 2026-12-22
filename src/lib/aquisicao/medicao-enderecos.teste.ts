/**
 * Testes de 15/12/2026 (Jurídico): nada de pixel/tag em /p/*;
 * page_location/page_referrer do Google sem parâmetros; `voltar`/`perfil`
 * fora da URL de /entrar antes do pixel.
 * Rodar: bun test ./src/lib/aquisicao/medicao-enderecos.teste.ts
 */
import { readdirSync, readFileSync } from "node:fs";
import { ROTAS_SEM_MEDICAO, rotaDeCaptacao } from "./rotas-medidas";
import { urlSemParametros } from "./google-logica";
import { CHAVE_PERFIL, CHAVE_VOLTAR, SCRIPT_PARAMETROS_ENTRADA } from "./parametros-entrada";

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
const ler = (p: string) => semComentarios(readFileSync(p, "utf8"));

// 1. /p/* sem medição
for (const r of ["/p/demomedico000000000000001", "/p/demomedico000000000000001/agendar", "/p/x", "/p/x/agendar?fbclid=abc", "/p"]) {
  igual(`${r} nao mede`, rotaDeCaptacao(r), false);
}
igual("/p esta na lista sem medicao", (ROTAS_SEM_MEDICAO as readonly string[]).includes("/p"), true);
for (const r of ["/", "/consulta-video", "/entrar", "/entrar/completar"]) igual(`${r} mede`, rotaDeCaptacao(r), true);
igual("rota parecida /paciente nao mede", rotaDeCaptacao("/paciente"), false);

// 1b. /c/* (paciente sem conta, dado de saúde): zero pixel e zero analytics
for (const r of ["/c", "/c/abc", "/c/abc?pagamento=sucesso", "/c/abc?fbclid=1&gclid=2", "/c/abc/"]) {
  igual(r + " nao mede", rotaDeCaptacao(r), false);
}
igual("/c esta na lista sem medicao", (ROTAS_SEM_MEDICAO as readonly string[]).includes("/c"), true);
// 1c. /meu-acesso (portal do paciente por CPF): idem
for (const r of ["/meu-acesso", "/meu-acesso/", "/meu-acesso?pagamento=sucesso&consulta=c1", "/meu-acesso?gclid=1"]) {
  igual(r + " nao mede", rotaDeCaptacao(r), false);
}
igual("/meu-acesso esta na lista sem medicao", (ROTAS_SEM_MEDICAO as readonly string[]).includes("/meu-acesso"), true);
// Sair de /entrar por navegação interna levaria o pixel já carregado para o portal.
const aba = ler("src/components/bion/acesso/AbaPaciente.tsx");
igual("login do paciente abre pagina inteira", /window\.location\.assign\(ROTA_PORTAL\)/.test(aba) && /window\.location\.replace\(ROTA_PORTAL\)/.test(aba), true);
igual("login do paciente sem navegacao interna nem evento", /useRouter|next\/link|dispararMeta|dispararGoogle|aquisicao/.test(aba), false);

const rastreamento = ler("src/components/bion/rastreamento/Rastreamento.tsx");
igual("Rastreamento so monta em rota de captacao", rastreamento.includes("rotaDeCaptacao("), true);
const arquivosLink = [
  "src/app/c/[token]/page.tsx",
  "src/app/meu-acesso/page.tsx",
  ...readdirSync("src/components/bion/acesso-paciente").map((f) => "src/components/bion/acesso-paciente/" + f),
];
for (const f of arquivosLink) {
  igual(f + " sem rastreamento", /fbq|gtag|dataLayer|googletagmanager|facebook|rastreamento|aquisicao|analytics/i.test(ler(f)), false);
}
const { default: configNext } = await import("../../../next.config");
const regras = (await configNext.headers?.()) ?? [];
for (const origem of ["/c/:path*", "/api/c/:path*", "/meu-acesso/:path*", "/api/paciente-cpf/:path*"]) {
  const i = regras.findIndex((x) => x.source === origem);
  const h = new Map((regras[i]?.headers ?? []).map((x) => [x.key, x.value]));
  igual(origem + " vem depois da regra geral", i > 0, true);
  igual(origem + " no-store", h.get("Cache-Control"), "no-store");
  igual(origem + " no-referrer", h.get("Referrer-Policy"), "no-referrer");
  igual(origem + " noindex", h.get("X-Robots-Tag"), "noindex, nofollow");
  igual(origem + " CSP sem rastreador", /facebook|google|doubleclick|stripe/i.test(h.get("Content-Security-Policy") ?? "facebook"), false);
}

// 2. Google sem parâmetros
igual("url sem query", urlSemParametros("https://bion.app/entrar?cadastro=1&voltar=%2Fp%2Fabc%2Fagendar"), "https://bion.app/entrar");
igual("url sem hash", urlSemParametros("https://bion.app/consulta-video#precos"), "https://bion.app/consulta-video");
igual("referrer externo sem query", urlSemParametros("https://www.google.com/search?q=medico"), "https://www.google.com/search");
igual("referrer vazio", urlSemParametros(""), "");
igual("referrer invalido", urlSemParametros("nao-e-url"), "");
const tag = ler("src/components/bion/rastreamento/GoogleTag.tsx");
igual("gtag set com paginas sem parametros", /gtag\("set", paginasSemParametros\(\)\)/.test(tag), true);
igual("page_view leva paginas sem parametros", /"page_view", \{\s*\.\.\.paginasSemParametros\(\)/.test(tag), true);
igual("demais eventos levam paginas sem parametros", /\.\.\.\(d\.dados \?\? \{\}\),\s*\.\.\.paginasSemParametros\(\)/.test(tag), true);

// 3. voltar/perfil fora da URL antes do pixel
const layout = readFileSync("src/app/layout.tsx", "utf8");
igual("script no head do layout", /<head>[\s\S]*SCRIPT_PARAMETROS_ENTRADA[\s\S]*<\/head>/.test(layout), true);

function rodar(url: string, tipoNav: string, guardado: Record<string, string> = {}) {
  const u = new URL(url);
  const store = new Map(Object.entries(guardado));
  let atual = u.pathname + u.search + u.hash;
  const location = { get pathname() { return new URL(atual, u.origin).pathname; }, get search() { return new URL(atual, u.origin).search; }, get hash() { return new URL(atual, u.origin).hash; } };
  const history = { state: null, replaceState: (_s: unknown, _t: string, novo: string) => { atual = novo; } };
  const sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const performance = { getEntriesByType: () => [{ type: tipoNav }] };
  new Function("location", "history", "sessionStorage", "performance", SCRIPT_PARAMETROS_ENTRADA)(location, history, sessionStorage, performance);
  return { url: atual, voltar: store.get(CHAVE_VOLTAR) ?? null, perfil: store.get(CHAVE_PERFIL) ?? null };
}
const ID = "demomedico000000000000001";
let r = rodar(`https://bion.app/entrar?cadastro=1&voltar=%2Fp%2F${ID}%2Fagendar&utm_source=google&gclid=G1&fbclid=F1`, "navigate");
igual("entrar: voltar sai da URL", r.url.includes("voltar"), false);
igual("entrar: voltar guardado", r.voltar, `/p/${ID}/agendar`);
igual("entrar: cadastro, utm, gclid e fbclid ficam", r.url, "/entrar?cadastro=1&utm_source=google&gclid=G1&fbclid=F1");
igual("entrar: sem /p/ na URL", r.url.includes("/p/"), false);
r = rodar(`https://bion.app/entrar/completar?perfil=paciente&voltar=%2Fp%2F${ID}%2Fagendar`, "navigate");
igual("completar: sem parametros", r.url, "/entrar/completar");
igual("completar: perfil guardado", r.perfil, "paciente");
igual("completar: voltar guardado", r.voltar, `/p/${ID}/agendar`);
r = rodar("https://bion.app/entrar?cadastro=1", "reload", { [CHAVE_VOLTAR]: `/p/${ID}/agendar` });
igual("recarga mantem voltar guardado", r.voltar, `/p/${ID}/agendar`);
r = rodar("https://bion.app/entrar", "navigate", { [CHAVE_VOLTAR]: `/p/${ID}/agendar` });
igual("nova visita a /entrar sem voltar apaga o guardado", r.voltar, null);
r = rodar(`https://bion.app/consulta-video?voltar=%2Fp%2F${ID}%2Fagendar`, "navigate");
igual("outras paginas nao mudam", r.url, `/consulta-video?voltar=%2Fp%2F${ID}%2Fagendar`);

const entrar = ler("src/app/(bion)/entrar/page.tsx");
igual("entrar le voltar guardado", /q\.get\("voltar"\) \?\? voltarGuardado\(\)/.test(entrar), true);
const completar = ler("src/app/(bion)/entrar/completar/page.tsx");
igual("completar le perfil guardado", /q\.get\("perfil"\) \?\? perfilGuardado\(\)/.test(completar), true);
igual("completar le voltar guardado", /q\.get\("voltar"\) \?\? voltarGuardado\(\)/.test(completar), true);

console.log(`medicao-enderecos: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
