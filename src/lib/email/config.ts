/**
 * Configuração do SMTP próprio da BION (dez/2026). O SMTP embutido do
 * Supabase só envia e-mails de Auth e tem teto de 2/h no plano Free; os
 * e-mails da plataforma (aprovação de médico, avisos) saem por aqui.
 * Módulo puro (sem server-only) para poder ser testado direto.
 */

export interface ConfigSmtp {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

/**
 * Lê a configuração do ambiente. Sem host/usuário/senha não há SMTP:
 * devolve null e quem chama registra o motivo em auditoria (nunca finge
 * envio). Porta padrão 587 (STARTTLS); 465 liga TLS direto.
 */
export function configSmtpDeEnv(env: Record<string, string | undefined>): ConfigSmtp | null {
  const host = (env.BION_SMTP_HOST ?? "").trim();
  const user = (env.BION_SMTP_USER ?? "").trim();
  const pass = env.BION_SMTP_PASS ?? "";
  if (!host || !user || !pass) return null;
  const bruto = Number((env.BION_SMTP_PORT ?? "").trim() || 587);
  const port = Number.isInteger(bruto) && bruto > 0 && bruto <= 65535 ? bruto : 587;
  const from = (env.BION_EMAIL_REMETENTE ?? "").trim() || `"BION" <${user}>`;
  return { host, port, secure: port === 465, user, pass, from };
}
