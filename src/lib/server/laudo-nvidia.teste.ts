/**
 * Leitura antiga do laudo na NVIDIA: só entra quando a chave do DeepSeek
 * não está configurada. A rota prefere visaoLaudoDeepseek.
 *
 * Prova duas coisas:
 *  1. a rota /api/bion-ia/exame não tem caminho para o Gemini nem para o
 *     SDK do sandbox — importa o DeepSeek e, na falta da chave, a NVIDIA;
 *  2. o comportamento da NVIDIA: com ela liberada e a chave, a imagem vai
 *     para a base dela; PDF e ambiente sem liberação/chave devolvem null
 *     sem nenhuma chamada de rede.
 *
 * Rodar: node --loader <loader> src/lib/server/laudo-nvidia.teste.ts
 */
import { readFileSync } from "fs";
import { NVIDIA_BASE, visaoLaudoNvidia } from "./llm-nvidia";

let ok = 0;
let falhas = 0;
function igual(nome: string, atual: unknown, esperado: unknown) {
  if (Object.is(atual, esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(atual)}`);
  }
}

const CHAVES = ["BION_LLM_NVIDIA_ATIVO", "NVIDIA_API_KEY", "BION_LLM_NVIDIA_BASE_URL", "BION_LLM_NVIDIA_VISAO", "BION_LLM_RESERVA_GEMINI", "BION_LLM_GEMINI_API_KEY"];
const antes: Record<string, string | undefined> = {};
for (const k of CHAVES) antes[k] = process.env[k];
function env(v: Record<string, string | undefined>) {
  for (const k of CHAVES) {
    if (k in v) {
      if (v[k] === undefined) delete process.env[k];
      else process.env[k] = v[k];
    }
  }
}
function restaurar() {
  env(antes);
}

async function principal() {
  // ---- 1. A rota perdeu o caminho do Gemini ----
  const rota = readFileSync("src/app/api/bion-ia/exame/route.ts", "utf8");
  igual("rota importa visaoLaudoNvidia", rota.includes("visaoLaudoNvidia") && rota.includes('from "@/lib/server/llm-nvidia"'), true);
  igual("rota importa visaoLaudoDeepseek", rota.includes("visaoLaudoDeepseek") && rota.includes('from "@/lib/server/llm-deepseek"'), true);
  igual("rota escolhe o DeepSeek quando a chave existe", rota.includes("deepseekConfigurado()"), true);
  igual("rota não chama visaoGemini", /visaoGemini/.test(rota), false);
  igual("rota não usa nada do canal Gemini", /geminiConfig|geminiPost|reservaGemini|generativelanguage/i.test(rota), false);
  igual("rota não usa o SDK do sandbox", /z-ai-web-dev-sdk|\bZAI\b/.test(rota), false);
  igual("rota não usa obterLLM", /obterLLM/.test(rota), false);

  const llm = readFileSync("src/lib/server/llm.ts", "utf8");
  igual("visaoGemini removida da camada", /export async function visaoGemini/.test(llm), false);
  igual("MODELOS_VISAO removido", /MODELOS_VISAO/.test(llm), false);

  // ---- 2. Comportamento ----
  const chamadas: { url: string; corpo: unknown }[] = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
    chamadas.push({ url: String(url), corpo: JSON.parse(String(init?.body ?? "{}")) });
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '{"exames":[]}' } }] }),
    };
  }) as typeof globalThis.fetch;

  try {
    env({ BION_LLM_NVIDIA_ATIVO: "true", NVIDIA_API_KEY: "chave-de-teste", BION_LLM_NVIDIA_BASE_URL: undefined, BION_LLM_NVIDIA_VISAO: undefined, BION_LLM_RESERVA_GEMINI: undefined, BION_LLM_GEMINI_API_KEY: "chave-gemini-de-teste" });

    const texto = await visaoLaudoNvidia("image/png", "QUJD", "extraia o laudo", { timeoutMs: 1000 });
    igual("imagem: devolve o texto da NVIDIA", texto, '{"exames":[]}');
    igual("imagem: uma única chamada", chamadas.length, 1);
    igual("imagem: vai para a base da NVIDIA", (chamadas[0]?.url ?? "").startsWith(NVIDIA_BASE), true);
    igual("imagem: o corpo leva o laudo como data URL", JSON.stringify(chamadas[0]?.corpo ?? {}).includes("data:image/png;base64,QUJD"), true);

    chamadas.length = 0;
    igual("PDF: sem leitura (a visão da NVIDIA recebe imagem)", await visaoLaudoNvidia("application/pdf", "QUJD", "p", { timeoutMs: 1000 }), null);
    igual("PDF: nada é enviado", chamadas.length, 0);

    env({ BION_LLM_NVIDIA_ATIVO: undefined });
    igual("sem liberação da NVIDIA: sem leitura", await visaoLaudoNvidia("image/png", "QUJD", "p", { timeoutMs: 1000 }), null);
    igual("sem liberação: nada é enviado", chamadas.length, 0);

    env({ BION_LLM_NVIDIA_ATIVO: "true", NVIDIA_API_KEY: undefined });
    igual("sem chave: sem leitura", await visaoLaudoNvidia("image/png", "QUJD", "p", { timeoutMs: 1000 }), null);
    igual("sem chave: nada é enviado", chamadas.length, 0);
  } finally {
    globalThis.fetch = fetchOriginal;
    restaurar();
  }

  console.log(`laudo NVIDIA: ${ok} ok, ${falhas} falha(s)`);
  if (falhas) process.exitCode = 1;
}

principal().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});