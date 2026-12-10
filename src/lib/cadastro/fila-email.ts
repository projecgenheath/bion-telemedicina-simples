/**
 * Fila de e-mail do Supabase (dez/2026): o SMTP embutido tem teto baixo de
 * envios por hora. Com a fila cheia, o Auth recusa signUp e reset com 429
 * (over_email_send_rate_limit) e a conta NÃO é criada. É um estado temporário
 * do projeto, não erro nos dados da pessoa: as rotas respondem com uma
 * mensagem clara de "tente de novo em alguns minutos" em vez do erro genérico
 * de cadastro, que fazia a pessoa achar que o problema era com ela.
 * Módulo puro (sem server-only) para poder ser testado direto.
 */
export const ERRO_FILA_EMAIL =
  "O serviço de e-mail atingiu o limite de envios da última hora. Aguarde alguns minutos e tente novamente.";

type ErroProvedor = {
  code?: string | null;
  message?: string | null;
  status?: number | null;
} | null | undefined;

/** true quando o provedor recusou por limite de envio de e-mail (fila cheia). */
export function erroFilaEmail(error: ErroProvedor): boolean {
  if (!error) return false;
  if (error.code === "over_email_send_rate_limit") return true;
  if (error.status === 429) return true;
  return (error.message ?? "").toLowerCase().includes("email rate limit");
}
