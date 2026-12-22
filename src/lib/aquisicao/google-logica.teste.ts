/**
 * Testes das regras da Google tag (lib/aquisicao/google-logica.ts).
 * Rodar: bun test ./src/lib/aquisicao/google-logica.teste.ts
 *
 * O que este arquivo protege: ID errado tem que desligar a tag (nunca carregar
 * o Google com lixo), a conversão só existe com ID + rótulo, o Consent Mode
 * nasce negado e o e-mail/telefone só saem normalizados para virar hash.
 */
import {
  corpoCompraGoogle,
  estadosConsentimento,
  eventoComConversao,
  idAds,
  idGa4,
  linkConversao,
  rotuloConversao,
} from "./google-logica";
import { ROTAS_SEM_MEDICAO, rotaDeCaptacao } from "./rotas-medidas";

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

// ID do Ads
igual("AW valido", idAds("AW-123456789"), "AW-123456789");
igual("AW real recebido em 14/12", idAds("AW-18635191316"), "AW-18635191316");
igual("AW com espaco", idAds("  AW-987654321  "), "AW-987654321");
igual("AW sem prefixo nao passa", idAds("123456789"), null);
igual("AW curto demais nao passa", idAds("AW-12"), null);
igual("AW com letra nao passa", idAds("AW-12a456"), null);
igual("AW vazio nao passa", idAds(""), null);
igual("AW de numero nao passa", idAds(42), null);

// ID do GA4
igual("G valido", idGa4("G-ABCDE12345"), "G-ABCDE12345");
igual("G minusculo vira maiusculo", idGa4("g-abcde12345"), "G-ABCDE12345");
igual("G sem prefixo nao passa", idGa4("ABCDE12345"), null);
igual("G com hifen extra nao passa", idGa4("G-ABCD-E123"), null);

// Rótulo e destino da conversão
igual("rotulo valido", rotuloConversao("AbC_d-123"), "AbC_d-123");
igual("rotulo real recebido em 14/12", rotuloConversao("cV1HCoMMuBwdE-Jto-bVF"), "cV1HCoMMuBwdE-Jto-bVF");
igual("rotulo com barra nao passa", rotuloConversao("AW-1/AbC"), null);
igual("rotulo curto demais nao passa", rotuloConversao("ab"), null);
igual("destino montado", linkConversao("AW-123456789", "AbC_d-123"), "AW-123456789/AbC_d-123");
igual("sem rotulo nao ha destino", linkConversao("AW-123456789", null), null);
igual("sem id nao ha destino", linkConversao(null, "AbC_d-123"), null);

// Consent Mode v2: negado por padrão, liberado só com aceite
igual("sem aceite tudo negado", estadosConsentimento(false), {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "denied",
});
igual("com aceite mede, mas personalizacao e dados do usuario continuam negados", estadosConsentimento(true), {
  ad_storage: "granted",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "granted",
});

// Quais eventos têm conversão no Ads
igual("generate_lead tem conversao", eventoComConversao("generate_lead"), true);
igual("sign_up tem conversao", eventoComConversao("sign_up"), true);
igual("purchase tem conversao", eventoComConversao("purchase"), true);
igual("page_view nao tem conversao", eventoComConversao("page_view"), false);
igual("evento inventado nao tem conversao", eventoComConversao("add_to_cart"), false);

// Corpo da compra enviado ao GA4 (Measurement Protocol): só o gclid
type CorpoCompra = {
  client_id: string;
  user_data?: Record<string, string>;
  events: Array<{ name: string; params: Record<string, unknown> }>;
};
const compra = corpoCompraGoogle({
  clienteId: "aleatorio.1",
  gclid: "gclid_do_anuncio",
}) as CorpoCompra;
const paramsCompra = compra.events[0].params;
igual("evento e purchase", compra.events[0].name, "purchase");
igual("gclid vai junto", paramsCompra.gclid, "gclid_do_anuncio");
igual("parametros da compra: so gclid", Object.keys(paramsCompra).sort(), ["gclid"]);
igual("corpo: so client_id e events", Object.keys(compra).sort(), ["client_id", "events"]);
igual("sem user_data", "user_data" in compra, false);
for (const proibido of ["value", "currency", "transaction_id", "email", "phone", "sha256", "user_data", "items"]) {
  igual(`compra sem ${proibido}`, JSON.stringify(compra).includes(proibido), false);
}
igual("debug fica fora por padrao", "debug_mode" in paramsCompra, false);

const semGclid = corpoCompraGoogle({ clienteId: "aleatorio.2" }) as CorpoCompra;
igual("compra sem gclid nao inventa campo", Object.keys(semGclid.events[0].params), []);

// Pedido do Alisson (15/12): nenhum valor, e-mail, telefone ou hash sai para o Google.
{
  const { readFileSync } = await import("node:fs");
  const semComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const arquivos = [
    "src/lib/server/google-conversoes.ts",
    "src/components/bion/rastreamento/GoogleTag.tsx",
    "src/lib/aquisicao/google-cliente.ts",
    "src/lib/aquisicao/google-logica.ts",
  ];
  for (const arq of arquivos) {
    // Ignora comentários: só o código conta.
    const fonte = readFileSync(arq, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const proibido of ["user_data", "sha256", "emailHash", "telefoneHash", "hashSha256", "usuario?."]) {
      igual(`${arq} sem ${proibido}`, new RegExp(`(?<!ad_)${proibido.replace("?", "\\?")}`).test(fonte), false);
    }
  }
  const servidor = semComentarios(readFileSync("src/lib/server/google-conversoes.ts", "utf8"));
  igual("servidor nao le o valor do pagamento", /valor/.test(servidor), false);
  igual("servidor nao le telefone", /telefone/.test(servidor), false);
  const tag = semComentarios(readFileSync("src/components/bion/rastreamento/GoogleTag.tsx", "utf8"));
  igual("tag desliga personalizacao de anuncios", tag.includes("allow_ad_personalization_signals: false"), true);
  igual("tag desliga sinais do Google (remarketing)", tag.includes("allow_google_signals: false"), true);
  const cadastro = semComentarios(readFileSync("src/components/bion/acesso/FormularioCadastro.tsx", "utf8"));
  igual("cadastro nao passa usuario ao Google", /dispararGoogle\([^)]*usuario/.test(cadastro), false);
}

// Onde a medição pode existir: captação sim, tela de saúde nunca
igual("home mede", rotaDeCaptacao("/"), true);
igual("entrar NAO mede (CPF e data de nascimento)", rotaDeCaptacao("/entrar"), false);
igual("perfil publico NAO mede", rotaDeCaptacao("/p/medico-1"), false);
igual("agenda do perfil NAO mede", rotaDeCaptacao("/p/medico-1/agendar"), false);
igual("consulta por video (anuncio) mede", rotaDeCaptacao("/consulta-video"), true);
igual("consulta por video com gclid mede", rotaDeCaptacao("/consulta-video?gclid=abc"), true);
igual("subrota de consulta-video nao mede", rotaDeCaptacao("/consulta-video/outra"), false);
igual("home com UTM medida", rotaDeCaptacao("/?gclid=abc"), true);
for (const rota of ROTAS_SEM_MEDICAO) {
  igual(`${rota} nao mede`, rotaDeCaptacao(rota), false);
}
igual("subrota de saude nao mede", rotaDeCaptacao("/prontuario/123"), false);

console.log(`\ngoogle-logica: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
