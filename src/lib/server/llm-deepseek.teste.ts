/**
 * Canal DeepSeek: chat, stream e leitura de laudo.
 * Rodar: bun --conditions react-server src/lib/server/llm-deepseek.teste.ts
 */
import {
  DEEPSEEK_BASE_PADRAO,
  DEEPSEEK_MODELO_PADRAO,
  chatDeepseek,
  visaoLaudoDeepseek,
} from "./llm-deepseek";

const CHAVES = [
  "BION_LLM_DEEPSEEK_API_KEY",
  "BION_LLM_DEEPSEEK_BASE_URL",
  "BION_LLM_DEEPSEEK_MODEL",
  "BION_LLM_DEEPSEEK_THINKING",
  "NVIDIA_API_KEY",
  "BION_LLM_NVIDIA_ATIVO",
];
const antes: Record<string, string | undefined> = {};
for (const k of CHAVES) antes[k] = process.env[k];

let ok = 0;
let falhas = 0;
function igual(nome: string, atual: unknown, esperado: unknown) {
  const bate = Object.is(atual, esperado) || JSON.stringify(atual) === JSON.stringify(esperado);
  if (bate) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}`);
  }
}

type Chamada = { url: string; corpo: Record<string, unknown> };
const chamadas: Chamada[] = [];
const fetchOriginal = globalThis.fetch;

function mock(handler: () => Response) {
  globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
    chamadas.push({
      url: String(url),
      corpo: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    });
    return handler();
  }) as typeof fetch;
}

function restaurar() {
  globalThis.fetch = fetchOriginal;
  for (const k of CHAVES) {
    if (antes[k] === undefined) delete process.env[k];
    else process.env[k] = antes[k];
  }
}

async function principal() {
  try {
    delete process.env.BION_LLM_DEEPSEEK_BASE_URL;
    delete process.env.BION_LLM_DEEPSEEK_MODEL;
    delete process.env.BION_LLM_DEEPSEEK_THINKING;
    delete process.env.NVIDIA_API_KEY;
    delete process.env.BION_LLM_NVIDIA_ATIVO;
    process.env.BION_LLM_DEEPSEEK_API_KEY = "chave-teste-deepseek";

    mock(
      () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "ola", reasoning_content: "penso" } }] }),
          { status: 200 },
        ),
    );
    const chat = await chatDeepseek([{ role: "user", content: "oi" }], { timeoutMs: 1000 });
    igual("chat texto", chat.texto, "ola");
    igual("chat url", (chamadas[0]?.url ?? "").startsWith(`${DEEPSEEK_BASE_PADRAO}/chat/completions`), true);
    igual("chat modelo", chamadas[0]?.corpo.model, DEEPSEEK_MODELO_PADRAO);
    igual("chat thinking", chamadas[0]?.corpo.enable_thinking, true);
    igual("chat sem thinking disabled", JSON.stringify(chamadas[0]?.corpo ?? {}).includes('"type":"disabled"'), false);

    chamadas.length = 0;
    const sse =
      'data: {"choices":[{"delta":{"reasoning_content":"penso"}}]}\n\n' +
      'data: {"choices":[{"delta":{"content":"oi"}}]}\n\n' +
      "data: [DONE]\n\n";
    mock(() => new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } }));
    const { chatStreamComFonte } = await import("./llm");
    const tipos: string[] = [];
    let fonte = "";
    for await (const ev of chatStreamComFonte([{ role: "user", content: "oi" }], 8_000, { requestId: "ds_teste" })) {
      tipos.push(ev.tipo);
      if (ev.tipo === "fim") fonte = ev.fonte;
    }
    igual("stream tipos", tipos.join(","), "raciocinio,delta,fim");
    igual("stream fonte", fonte, "deepseek");
    igual("stream url", (chamadas[0]?.url ?? "").includes("token-plan"), true);
    igual("stream sem nvidia", chamadas.some((c) => c.url.includes("integrate.api.nvidia.com")), false);
    igual("stream modelo", chamadas[0]?.corpo.model, DEEPSEEK_MODELO_PADRAO);
    igual("stream thinking", chamadas[0]?.corpo.enable_thinking, true);

    chamadas.length = 0;
    mock(
      () => new Response(JSON.stringify({ choices: [{ message: { content: '{"exames":[]}' } }] }), { status: 200 }),
    );
    igual(
      "visao imagem",
      await visaoLaudoDeepseek("image/png", "QUJD", "extraia", { timeoutMs: 1000 }),
      '{"exames":[]}',
    );
    igual("visao imagem thinking", chamadas[0]?.corpo.enable_thinking, false);
    igual(
      "visao imagem data url",
      JSON.stringify(chamadas[0]?.corpo ?? {}).includes("data:image/png;base64,QUJD"),
      true,
    );

    chamadas.length = 0;
    igual(
      "visao pdf",
      await visaoLaudoDeepseek("application/pdf", "QUJD", "extraia", { timeoutMs: 1000 }),
      '{"exames":[]}',
    );
    const corpoPdf = JSON.stringify(chamadas[0]?.corpo ?? {});
    igual("visao pdf nome", corpoPdf.includes("laudo.pdf"), true);
    igual("visao pdf data", corpoPdf.includes("data:application/pdf;base64,QUJD"), true);
    igual("visao pdf thinking", chamadas[0]?.corpo.enable_thinking, false);

    delete process.env.BION_LLM_DEEPSEEK_API_KEY;
    chamadas.length = 0;
    igual("sem chave", await visaoLaudoDeepseek("image/png", "QUJD", "p", { timeoutMs: 1000 }), null);
    igual("sem chave sem fetch", chamadas.length, 0);
  } finally {
    restaurar();
  }

  console.log(`deepseek: ${ok} ok, ${falhas} falha(s)`);
  if (falhas) process.exitCode = 1;
}

principal().catch((e) => {
  console.error(e instanceof Error ? e.message : "erro");
  process.exitCode = 1;
});
