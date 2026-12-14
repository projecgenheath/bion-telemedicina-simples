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
  emailNormalizado,
  estadosConsentimento,
  eventoComConversao,
  idAds,
  idGa4,
  linkConversao,
  rotuloConversao,
  telefoneNormalizado,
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
igual("com aceite tudo liberado", estadosConsentimento(true), {
  ad_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
  analytics_storage: "granted",
});

// Enhanced Conversions: só o normalizado vira hash
igual("email normalizado", emailNormalizado("  Alisson@Exemplo.COM "), "alisson@exemplo.com");
igual("email sem arroba nao passa", emailNormalizado("alisson.exemplo.com"), null);
igual("email vazio nao passa", emailNormalizado(""), null);
igual("telefone com mascara vira digitos com 55", telefoneNormalizado("(11) 98888-7777"), "5511988887777");
igual("telefone que ja tem 55 nao duplica", telefoneNormalizado("5511988887777"), "5511988887777");
igual("telefone fixo de 10 digitos passa", telefoneNormalizado("1133334444"), "551133334444");
igual("telefone curto demais nao passa", telefoneNormalizado("98888"), null);
igual("telefone vazio nao passa", telefoneNormalizado("   "), null);

// Quais eventos têm conversão no Ads
igual("generate_lead tem conversao", eventoComConversao("generate_lead"), true);
igual("sign_up tem conversao", eventoComConversao("sign_up"), true);
igual("purchase tem conversao", eventoComConversao("purchase"), true);
igual("page_view nao tem conversao", eventoComConversao("page_view"), false);
igual("evento inventado nao tem conversao", eventoComConversao("add_to_cart"), false);

// Corpo da compra enviado ao GA4 (Measurement Protocol)
type CorpoCompra = {
  client_id: string;
  user_data?: Record<string, string>;
  events: Array<{ name: string; params: Record<string, unknown> }>;
};
const compra = corpoCompraGoogle({
  pagamentoId: "pag_123",
  valor: 150,
  clienteId: "cliente_hash",
  emailHash: "hash_email",
  telefoneHash: "hash_tel",
  gclid: "gclid_do_anuncio",
}) as CorpoCompra;
const paramsCompra = compra.events[0].params;
igual("transaction_id unico pela compra", paramsCompra.transaction_id, "compra_pag_123");
igual("valor em reais", paramsCompra.value, 150);
igual("moeda BRL", paramsCompra.currency, "BRL");
igual("gclid vai junto", paramsCompra.gclid, "gclid_do_anuncio");
igual("email so como hash", compra.user_data?.sha256_email_address, "hash_email");
igual("telefone so como hash", compra.user_data?.sha256_phone_number, "hash_tel");
igual("nenhum e-mail em claro no corpo", JSON.stringify(compra).includes("@"), false);
igual("debug fica fora por padrao", "debug_mode" in paramsCompra, false);

const semExtras = corpoCompraGoogle({ pagamentoId: "p", valor: NaN, clienteId: "c" }) as CorpoCompra;
igual("valor invalido nao vira NaN", semExtras.events[0].params.value, 0);
igual("compra sem gclid nao inventa campo", "gclid" in semExtras.events[0].params, false);

// Onde a medição pode existir: captação sim, tela de saúde nunca
igual("home mede", rotaDeCaptacao("/"), true);
igual("entrar mede", rotaDeCaptacao("/entrar"), true);
igual("perfil publico mede", rotaDeCaptacao("/p/medico-1"), true);
igual("perfil com agendar mede", rotaDeCaptacao("/p/medico-1/agendar"), true);
igual("home com UTM medida", rotaDeCaptacao("/?gclid=abc"), true);
for (const rota of ROTAS_SEM_MEDICAO) {
  igual(`${rota} nao mede`, rotaDeCaptacao(rota), false);
}
igual("subrota de saude nao mede", rotaDeCaptacao("/prontuario/123"), false);

console.log(`\ngoogle-logica: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
