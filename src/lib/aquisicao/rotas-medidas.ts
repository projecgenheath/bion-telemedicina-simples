/**
 * Onde a medição de anúncios pode existir.
 *
 * Regra fixa do produto: só páginas públicas de captação. Tela de saúde e área
 * logada nunca montam pixel nem Google tag. /entrar também não (decisão do
 * Alisson, 22/12/2026): ali o paciente digita CPF e data de nascimento.
 * Fica em arquivo puro para os testes travarem essa regra sem depender de React.
 */
export function rotaDeCaptacao(pathname: string): boolean {
  const p = pathname.split("?")[0].replace(/\/+$/, "") || "/";
  return p === "/" || p === "/consulta-video";
}

/** Login e cadastros (/entrar e /entrar/*): nenhum script de medição pode estar na página, nem herdado de outra. */
export function rotaDeAcesso(pathname: string): boolean {
  const p = pathname.split("?")[0].replace(/\/+$/, "");
  return p === "/entrar" || p.startsWith("/entrar/");
}

/** Lista curta só para documentar o que está fora (usada nos testes). */
export const ROTAS_SEM_MEDICAO = [
  "/paciente",
  "/medico",
  "/consulta",
  "/prontuario",
  "/exames",
  "/receitas",
  "/mensagens",
  "/travas",
  "/painel",
  "/p",
  "/c",
  "/meu-acesso",
  "/entrar",
] as const;
