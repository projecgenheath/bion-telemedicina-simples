export const BOTAO =
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50";

export type Resposta<T> = { ok: true; dados: T } | { ok: false; status: number; erro: string };

/** Chamada às rotas /api/c/*: sempre sem cache, com mensagem pronta para a tela. */
export async function chamarApi<T = unknown>(
  url: string,
  { method = "GET", corpo }: { method?: "GET" | "POST"; corpo?: unknown } = {},
): Promise<Resposta<T>> {
  try {
    const r = await fetch(url, {
      method,
      cache: "no-store",
      credentials: "same-origin",
      ...(corpo === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }),
    });
    const j = (await r.json().catch(() => null)) as (T & { erro?: string }) | null;
    if (r.ok && j) return { ok: true, dados: j };
    return { ok: false, status: r.status, erro: j?.erro ?? "Algo deu errado. Tente novamente." };
  } catch {
    return { ok: false, status: 0, erro: "Sem conexão. Confira sua internet e tente novamente." };
  }
}
