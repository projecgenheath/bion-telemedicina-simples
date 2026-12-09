/**
 * Canal DeepSeek da BION IA (chat, triagem e Copilot).
 *
 * Provedor: Alibaba Cloud Token Plan, região Singapura.
 * Modelo padrão: deepseek-v4.1-flash-1017 (o mesmo cadastrado no OpenBot).
 * Só assume a frente da cadeia quando BION_LLM_DEEPSEEK_API_KEY existe.
 * Sem a chave, a cadeia antiga (NVIDIA → Gemini → env) segue igual.
 *
 * Este modelo liga o raciocínio com enable_thinking (não tem nível "médio").
 * O raciocínio sai no canal separado e nunca entra no texto do paciente.
 * A leitura de laudos passa por visaoLaudoDeepseek (foto e PDF), com o
 * raciocínio desligado. Sem a chave, a rota volta à leitura antiga de imagem.
 */

export const DEEPSEEK_MODELO_PADRAO = "deepseek-v4.1-flash-1017";
export const DEEPSEEK_BASE_PADRAO = "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1";
const MAX_RACIOCINIO = 8_000;

export type MsgDeepseek = { role: "system" | "user" | "assistant"; content: string };
export type PedacoDeepseek = { canal: "texto" | "raciocinio"; texto: string };

type Env = Record<string, string | undefined>;

export function deepseekConfig(env: Env = process.env): {
  apiKey: string;
  baseUrl: string;
  model: string;
  pensar: boolean;
} {
  const apiKey = (env.BION_LLM_DEEPSEEK_API_KEY || "").trim();
  const baseUrl = (env.BION_LLM_DEEPSEEK_BASE_URL || DEEPSEEK_BASE_PADRAO).trim().replace(/\/+$/, "");
  const model = (env.BION_LLM_DEEPSEEK_MODEL || DEEPSEEK_MODELO_PADRAO).trim();
  const pensar = (env.BION_LLM_DEEPSEEK_THINKING || "true").trim().toLowerCase() !== "false";
  return { apiKey, baseUrl, model, pensar };
}

export function deepseekConfigurado(env: Env = process.env): boolean {
  return !!deepseekConfig(env).apiKey;
}

function corpo(mensagens: MsgDeepseek[], model: string, pensar: boolean, stream: boolean, maxTokens?: number) {
  return {
    model,
    messages: mensagens,
    enable_thinking: pensar,
    max_tokens: maxTokens ?? 1024,
    ...(stream ? { stream: true } : {}),
  };
}

export async function chatDeepseek(
  mensagens: MsgDeepseek[],
  o: { timeoutMs: number; maxTokens?: number },
  env: Env = process.env,
): Promise<{ texto: string | null; raciocinio: string }> {
  const { apiKey, baseUrl, model, pensar } = deepseekConfig(env);
  if (!apiKey) return { texto: null, raciocinio: "" };
  try {
    const r = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(corpo(mensagens, model, pensar, false, o.maxTokens)),
      signal: AbortSignal.timeout(Math.max(o.timeoutMs, 1_000)),
    });
    if (!r.ok) return { texto: null, raciocinio: "" };
    const j = (await r.json()) as {
      choices?: { message?: { content?: string | null; reasoning_content?: string | null } }[];
    };
    const msg = j.choices?.[0]?.message;
    const raciocinio = (msg?.reasoning_content || "").slice(0, MAX_RACIOCINIO);
    const texto = (msg?.content || "").trim();
    return { texto: texto || null, raciocinio };
  } catch {
    return { texto: null, raciocinio: "" };
  }
}

type Parte =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "file"; file: { filename: string; file_data: string } };

/**
 * Lê foto ou PDF de laudo. Sem a chave, devolve null e não chama a rede.
 * PDF vai como arquivo (file_data). Foto vai como imagem. O raciocínio fica
 * desligado: a rota precisa do JSON, não do pensamento.
 */
export async function visaoLaudoDeepseek(
  mime: string,
  base64: string,
  prompt: string,
  o: { timeoutMs: number },
  env: Env = process.env,
): Promise<string | null> {
  const { apiKey, baseUrl, model } = deepseekConfig(env);
  if (!apiKey || !base64) return null;
  const imagem = mime.startsWith("image/");
  const pdf = mime === "application/pdf";
  if (!imagem && !pdf) return null;
  const parte: Parte = imagem
    ? { type: "image_url", image_url: { url: `data:${mime};base64,${base64}` } }
    : { type: "file", file: { filename: "laudo.pdf", file_data: `data:application/pdf;base64,${base64}` } };
  try {
    const r = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: [{ type: "text", text: prompt }, parte] }],
        enable_thinking: false,
        max_tokens: 4096,
      }),
      signal: AbortSignal.timeout(Math.max(o.timeoutMs, 1_000)),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { choices?: { message?: { content?: string | null } }[] };
    const texto = (j.choices?.[0]?.message?.content || "").trim();
    return texto || null;
  } catch {
    return null;
  }
}

/** STREAM. Sem texto visível, o gerador termina vazio e a cadeia segue. */
export async function* streamDeepseek(
  mensagens: MsgDeepseek[],
  o: { timeoutMs: number; primeiroTokenMs?: number; maxTokens?: number },
  env: Env = process.env,
): AsyncGenerator<PedacoDeepseek> {
  const { apiKey, baseUrl, model, pensar } = deepseekConfig(env);
  if (!apiKey) return;
  const ctrl = new AbortController();
  const total = setTimeout(() => ctrl.abort(), Math.max(o.timeoutMs, 1_000));
  const primeiro = o.primeiroTokenMs ? setTimeout(() => ctrl.abort(), o.primeiroTokenMs) : null;
  let len = 0;
  let lenRac = 0;
  const soltarPrimeiro = () => {
    if (primeiro) clearTimeout(primeiro);
  };
  try {
    const r = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        Accept: "text/event-stream",
      },
      body: JSON.stringify(corpo(mensagens, model, pensar, true, o.maxTokens)),
      signal: ctrl.signal,
    });
    if (!r.ok || !r.body) return;
    const leitor = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await leitor.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const linha = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!linha.startsWith("data:")) continue;
        const dado = linha.slice(5).trim();
        if (dado === "[DONE]") continue;
        let j: { choices?: { delta?: { content?: string | null; reasoning_content?: string | null } }[] } | null = null;
        try {
          j = JSON.parse(dado);
        } catch {
          continue;
        }
        const delta = j?.choices?.[0]?.delta;
        const rc = delta?.reasoning_content ?? "";
        if (rc && lenRac < MAX_RACIOCINIO) {
          soltarPrimeiro();
          const corte = rc.slice(0, MAX_RACIOCINIO - lenRac);
          lenRac += corte.length;
          yield { canal: "raciocinio", texto: corte };
        }
        const visivel = delta?.content ?? "";
        if (visivel) {
          if (len === 0) soltarPrimeiro();
          len += visivel.length;
          yield { canal: "texto", texto: visivel };
        }
      }
    }
  } catch {
    // Sem texto: a cadeia segue. O detalhe do erro fica de fora para não vazar a chave.
  } finally {
    clearTimeout(total);
    if (primeiro) clearTimeout(primeiro);
    if (!ctrl.signal.aborted) ctrl.abort();
  }
}
