import "server-only";
import nodemailer from "nodemailer";
import { configSmtpDeEnv } from "@/lib/email/config";
import { emailAprovacaoMedico } from "@/lib/email/aprovacao-medico";

/**
 * Envio de e-mails da plataforma (dez/2026). SMTP próprio via BION_SMTP_*;
 * sem configuração o envio NÃO acontece e o motivo volta para quem chama
 * registrar em auditoria — nunca fingir sucesso. Falha de envio jamais
 * derruba a ação principal (ex.: a aprovação do médico já foi gravada).
 */

export type ResultadoEmail = { ok: true } | { ok: false; motivo: string };

export function smtpConfigurado(): boolean {
  return configSmtpDeEnv(process.env) !== null;
}

export async function enviarEmail(opts: {
  para: string;
  assunto: string;
  texto: string;
  html: string;
}): Promise<ResultadoEmail> {
  const cfg = configSmtpDeEnv(process.env);
  if (!cfg) return { ok: false, motivo: "smtp_nao_configurado" };
  try {
    const transporte = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass },
      // Teto curto: aprovação não pode ficar presa esperando SMTP lento.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    await transporte.sendMail({
      from: cfg.from,
      to: opts.para,
      subject: opts.assunto,
      text: opts.texto,
      html: opts.html,
    });
    return { ok: true };
  } catch (e) {
    console.error("[email] falha no envio SMTP:", e instanceof Error ? e.message : e);
    return { ok: false, motivo: "falha_envio" };
  }
}

/** E-mail de aprovação do médico: login + agenda + preço + cadastro + foto. */
export async function enviarEmailAprovacaoMedico(nome: string, email: string): Promise<ResultadoEmail> {
  const urlApp = process.env.NEXT_PUBLIC_APP_URL || "https://bion-telemedicina-simples.vercel.app";
  const conteudo = emailAprovacaoMedico(nome, urlApp);
  return enviarEmail({ para: email, ...conteudo });
}
