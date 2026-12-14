/**
 * Testes da atribuição de aquisição (lib/aquisicao/atribuicao.ts).
 * Rodar: bun test ./src/lib/aquisicao/atribuicao.teste.ts
 */
import {
  DIAS_PRIMEIRO_TOQUE,
  mesclarOrigem,
  normalizarOrigem,
  normalizarToque,
  resumirOrigem,
  textoLimpo,
  toqueAtribuido,
  toqueComSinal,
  toqueDaUrl,
} from "./atribuicao";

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

const AGORA = Date.parse("2026-12-11T12:00:00.000Z");
const DIA = 86_400_000;

const t = toqueDaUrl(
  "https://bion.app/?utm_source=meta&utm_medium=cpc&utm_campaign=captacao-dez&utm_content=video-a&utm_term=consulta&fbclid=abc123",
  "https://www.instagram.com/p/xyz",
  AGORA,
)!;
igual("lê utm_source", t.utmSource, "meta");
igual("lê utm_medium", t.utmMedium, "cpc");
igual("lê utm_campaign", t.utmCampaign, "captacao-dez");
igual("lê fbclid", t.fbclid, "abc123");
igual("referrer externo vira host+caminho", t.referrer, "instagram.com/p/xyz");
igual("landing mantém caminho e query", t.landing, "/?utm_source=meta&utm_medium=cpc&utm_campaign=captacao-dez&utm_content=video-a&utm_term=consulta&fbclid=abc123");
igual("toque com sinal", toqueComSinal(t), true);

const semSinal = toqueDaUrl("https://bion.app/p/medico", "https://bion.app/", AGORA)!;
igual("referrer do próprio site não conta", semSinal.referrer, null);
igual("visita sem utm não tem sinal", toqueComSinal(semSinal), false);

const organico = toqueDaUrl("https://bion.app/", "https://www.google.com/search?q=bion", AGORA)!;
igual("google sem utm usa o host no relatório", resumirOrigem({ versao: 1, primeiro: organico, ultimo: organico }).origem, "google.com");
igual("direto quando não há nada", resumirOrigem({ versao: 1, primeiro: semSinal, ultimo: semSinal }).origem, "direto");

const primeira = mesclarOrigem(null, t, AGORA);
igual("primeiro toque é o primeiro", primeira.primeiro.utmCampaign, "captacao-dez");
const depois = mesclarOrigem(primeira, semSinal, AGORA + DIA);
igual("visita direta não apaga o clique", depois.ultimo.fbclid, "abc123");
igual("primeiro toque continua", depois.primeiro.em, AGORA);

const outra = toqueDaUrl("https://bion.app/?utm_source=google&utm_campaign=mar", null, AGORA + 2 * DIA)!;
const trocado = mesclarOrigem(depois, outra, AGORA + 2 * DIA);
igual("novo clique vira o último toque", toqueAtribuido(trocado).utmSource, "google");
igual("primeiro toque permanece meta", trocado.primeiro.utmSource, "meta");

const vencida = mesclarOrigem(primeira, outra, AGORA + (DIAS_PRIMEIRO_TOQUE + 1) * DIA);
igual("primeiro toque expira em 180 dias", vencida.primeiro.utmSource, "google");
igual("último acompanha o novo", vencida.ultimo.utmSource, "google");

igual("texto limpo remove controle", textoLimpo("  a\u0000  b \n c  "), "a b c");
igual("texto limpo corta", textoLimpo("x".repeat(300))?.length, 200);
igual("normaliza toque sem landing", normalizarToque({ em: AGORA }), null);
igual("normaliza origem inválida", normalizarOrigem("nada"), null);
const normalizada = normalizarOrigem({ primeiro: t, ultimo: null }, AGORA)!;
igual("origem sem último usa o primeiro", normalizada.ultimo.em, t.em);
const futuro = normalizarToque({ ...t, em: AGORA + 10 * DIA }, AGORA)!;
igual("relógio muito à frente cai para agora", futuro.em, AGORA);

if (falhas) {
  console.log(`${falhas} falha(s), ${ok} teste(s) ok`);
  process.exit(1);
}
console.log(`${ok} testes ok`);