/** Laudos enviados à BION IA e se a leitura gravou resultados com o mesmo nome. */

export function laudosDaIa<T extends { consulta: string }>(arquivos: T[]): T[] {
  return arquivos.filter((a) => a.consulta === "BION IA");
}

/**
 * M-29: o que dizer sobre um arquivo enviado.
 *
 * A leitura era decidida só pelo nome do arquivo. Quando o paciente envia
 * dois "laudo.pdf", os dois batem com o mesmo exame e a tela afirma
 * resultado para o arquivo errado. Sem `arquivoId` no exame (depende do
 * banco), o honesto é não decidir quando o nome se repete.
 */
export type ResultadoLaudo = "lido" | "sem-resultado" | "indefinido";

export function resultadoDoLaudo(
  nome: string,
  exames: { arquivoNome?: string | null }[],
  nomesRepetidos: ReadonlySet<string> = new Set(),
): ResultadoLaudo {
  if (nomesRepetidos.has(nome)) return "indefinido";
  return exames.some((e) => !!e.arquivoNome && e.arquivoNome === nome) ? "lido" : "sem-resultado";
}

/**
 * Abre o original guardado no Storage. Devolve o erro para a tela mostrar.
 *
 * G-11: a janela é aberta no clique, de forma síncrona. Antes o `click()` do
 * link vinha DEPOIS do `await fetch` — fora do gesto do usuário o navegador
 * bloqueia o pop-up, o paciente tocava e nada abria, e a função dizia `ok`.
 */
export async function abrirArquivoOriginal(id: string, nome: string): Promise<{ ok: true } | { ok: false; erro: string }> {
  const janela = typeof window !== "undefined" ? window.open("", "_blank") : null;
  try {
    const res = await fetch(`/api/arquivos?id=${encodeURIComponent(id)}`, { credentials: "include" });
    const json = (await res.json().catch(() => ({}))) as { url?: unknown; erro?: unknown };
    if (!res.ok || typeof json.url !== "string") {
      janela?.close();
      return { ok: false, erro: typeof json.erro === "string" ? json.erro : "Não foi possível abrir o arquivo." };
    }
    if (janela) {
      janela.opener = null;
      janela.location.href = json.url;
    } else {
      // Sem a janela aberta no clique (pop-up bloqueado): tenta o link e
      // avisa que pode ter sido bloqueado, em vez de mentir "abriu".
      const a = document.createElement("a");
      a.href = json.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.download = nome;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return { ok: false, erro: "Seu navegador bloqueou a nova aba. Libere pop-ups para este site e toque de novo." };
    }
    return { ok: true };
  } catch {
    janela?.close();
    return { ok: false, erro: "Sem conexão. Tente de novo." };
  }
}
