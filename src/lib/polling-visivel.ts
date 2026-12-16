/**
 * Polling que respeita a aba oculta (economia de CPU na Vercel).
 *
 * A Vercel Hobby cobra "Active CPU" de cada chamada às rotas /api. Uma aba
 * esquecida aberta em segundo plano (médico no computador, paciente no
 * celular) não precisa consultar o servidor: ninguém está olhando. Este
 * utilitário roda `tarefa` a cada `intervaloMs` SÓ com a aba visível e,
 * ao voltar a ficar visível, roda uma vez na hora (se já passou o intervalo),
 * para a tela não mostrar dado velho.
 */

/** true quando a página está visível (ou fora do navegador, p.ex. testes). */
export function abaVisivel(doc: { visibilityState?: string } | undefined = typeof document === "undefined" ? undefined : document): boolean {
  return !doc || doc.visibilityState !== "hidden";
}

/** Decide se a rodada deve consultar: aba visível e intervalo vencido. */
export function deveConsultar(visivel: boolean, ultimaMs: number, agoraMs: number, intervaloMs: number): boolean {
  if (!visivel) return false;
  return agoraMs - ultimaMs >= intervaloMs - 250; // folga p/ jitter do timer
}

/**
 * Agenda `tarefa` a cada `intervaloMs` enquanto a aba estiver visível.
 * Devolve a função de limpeza (use no retorno do useEffect).
 * `imediato`: roda já na montagem (padrão true).
 */
export function intervaloVisivel(tarefa: () => void, intervaloMs: number, opcoes: { imediato?: boolean } = {}): () => void {
  let ultima = 0;
  const rodar = () => {
    if (!deveConsultar(abaVisivel(), ultima, Date.now(), intervaloMs)) return;
    ultima = Date.now();
    tarefa();
  };
  if (opcoes.imediato !== false) rodar();
  else ultima = Date.now();
  const id = setInterval(rodar, intervaloMs);
  const aoMudar = () => {
    if (abaVisivel()) rodar();
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", aoMudar);
  return () => {
    clearInterval(id);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", aoMudar);
  };
}
