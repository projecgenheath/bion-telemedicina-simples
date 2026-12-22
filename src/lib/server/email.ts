import "server-only";
import nodemailer from "nodemailer";
import { configSmtpDeEnv } from "@/lib/email/config";
import { emailAprovacaoMedico } from "@/lib/email/aprovacao-medico";
import { emailConsultaAgendada, emailConsultaEm30Min, type DadosConsultaEmail } from "@/lib/email/consulta-paciente";
import { emailLembreteConfiguracao } from "@/lib/email/lembrete-configuracao";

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
  // Paciente sem conta (link do captador): o endereço técnico não existe.
  if (opts.para.endsWith("@sem-login.bion.internal")) return { ok: false, motivo: "paciente_sem_email" };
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

function urlApp(): string {
  return process.env.NEXT_PUBLIC_APP_URL || "https://bionsaude.app";
}

/** E-mail de aprovação do médico: boas-vindas, agenda, preço, foto e perfil público. */
export async function enviarEmailAprovacaoMedico(nome: string, email: string, medicoId?: string): Promise<ResultadoEmail> {
  return enviarEmail({ para: email, ...emailAprovacaoMedico(nome, urlApp(), medicoId) });
}

export async function enviarEmailLembreteConfiguracao(
  nome: string,
  email: string,
  valor: number,
  horarios: string,
): Promise<ResultadoEmail> {
  return enviarEmail({ para: email, ...emailLembreteConfiguracao(nome, urlApp(), valor, horarios) });
}

export async function enviarEmailConsultaAgendada(para: string, dados: DadosConsultaEmail): Promise<ResultadoEmail> {
  return enviarEmail({ para, ...emailConsultaAgendada({ ...dados, urlApp: urlApp() }) });
}

export async function enviarEmailConsultaEm30Min(para: string, dados: DadosConsultaEmail): Promise<ResultadoEmail> {
  return enviarEmail({ para, ...emailConsultaEm30Min({ ...dados, urlApp: urlApp() }) });
}
