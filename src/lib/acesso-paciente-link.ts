/**
 * Captadores (PR 5) — regras puras do acesso do paciente SEM conta pelo
 * link/QR Code /c/<token>: CPF + data de nascimento, trava de erros, duração
 * da sessão e documentos recentes. Isomórfico, sem banco e sem segredo.
 */
import { MAX_TENTATIVAS_ACESSO_PACIENTE } from "./captadores-modelo";
import { janelaSala } from "./janela-sala";

/** Cookie httpOnly da sessão (o valor é o token opaco; o banco guarda só o SHA-256). */
export const COOKIE_SESSAO_PACIENTE = "bion_paciente_consulta";

/** Erros do mesmo CPF (ou do mesmo link) até bloquear. */
export const MAX_ERROS_ACESSO = MAX_TENTATIVAS_ACESSO_PACIENTE;
/** Limite por IP: maior de propósito, porque a rede do celular e a da recepção são divididas por muita gente. */
export const MAX_ERROS_ACESSO_IP = 20;
/** Duração do bloqueio e janela em que os erros contam. */
export const BLOQUEIO_ACESSO_MIN = 30;
export const DURACAO_SESSAO_PACIENTE_HORAS = 4;
/** Só receitas e atestados emitidos nos últimos N dias saem por esta rota. */
export const JANELA_DOCUMENTOS_RECENTES_DIAS = 90;
export const TIPOS_DOCUMENTO_LINK = ["receita", "atestado"] as const;

/** Mesma resposta (401) para link inexistente, vencido, revogado, CPF errado ou data errada. */
export const ERRO_ACESSO_NEUTRO =
  "Não foi possível validar seus dados. Confira o link, o CPF e a data de nascimento.";
export const ERRO_ACESSO_BLOQUEADO =
  "Muitas tentativas. Por segurança, aguarde 30 minutos e tente novamente.";
export const ERRO_SESSAO_PACIENTE = "Sua sessão terminou. Confirme seus dados novamente.";

/** Texto do Jurídico (22/12/2026; Res. CFM 2.314/2022, art. 15, e LGPD): não editar sem ele.
 * Versão do aceite de teleconsulta feito pelo link. Mudou o texto: troque a versão. */
export const VERSAO_TELECONSULTA_LINK = "teleconsulta-link-v1-2026-12-22";
export const TEXTO_ACEITE_TELECONSULTA =
  "Concordo em ser atendido(a) por vídeo (teleconsulta), ciente das limitações do atendimento remoto (sem exame físico presencial e não indicado para urgências), autorizo a transmissão de áudio, imagem e dados de saúde para este atendimento e li os Termos de Uso e a Política de Privacidade.";

export const ACAO_ACEITE_TELECONSULTA_LINK = "CONSENTIMENTO_TELECONSULTA_LINK";

export function finalidadeTeleconsultaLink(consultaId: string): string {
  return `Aceite de teleconsulta pelo link (${VERSAO_TELECONSULTA_LINK}) - consulta ${consultaId}`;
}

const MIN_MS = 60_000;
const HORA_MS = 60 * MIN_MS;
const DIA_MS = 24 * HORA_MS;

/** Token opaco de 32 bytes em base64url (43 caracteres). */
export function formatoTokenValido(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export type DadosAcesso = { cpfDigitos: string; dataNascimento: string; turnstileToken: string };

/** Só confere o FORMATO (não consulta nada): por isso pode responder 400 sem revelar se os dados existem. */
export function lerDadosAcesso(corpo: unknown): DadosAcesso | null {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return null;
  const c = corpo as Record<string, unknown>;
  if (typeof c.cpf !== "string" || typeof c.dataNascimento !== "string" || c.cpf.length > 20) return null;
  const cpfDigitos = c.cpf.replace(/\D/g, "");
  if (cpfDigitos.length !== 11) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.dataNascimento);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== c.dataNascimento) return null;
  const t = typeof c.turnstileToken === "string" ? c.turnstileToken.slice(0, 2048) : "";
  return { cpfDigitos, dataNascimento: c.dataNascimento, turnstileToken: t };
}

export function fimDoBloqueio(agora: Date): Date {
  return new Date(agora.getTime() + BLOQUEIO_ACESSO_MIN * MIN_MS);
}

/**
 * Sessão curta (4 h). Se a sala abre dentro desse prazo, a sessão vai até a
 * sala fechar: o paciente não pode cair no meio da consulta.
 */
export function expiracaoSessaoPaciente(dataConsulta: Date, agora: Date): Date {
  const padrao = agora.getTime() + DURACAO_SESSAO_PACIENTE_HORAS * HORA_MS;
  const { abreEm, fechaEm } = janelaSala(dataConsulta);
  return new Date(new Date(abreEm).getTime() < padrao ? Math.max(padrao, new Date(fechaEm).getTime()) : padrao);
}

export function corteDocumentosRecentes(agora: Date = new Date()): Date {
  return new Date(agora.getTime() - JANELA_DOCUMENTOS_RECENTES_DIAS * DIA_MS);
}

/** Receita/atestado DESTA consulta, DESTE paciente e recente. Fora disso, não sai. */
export function documentoLiberadoNoLink(
  d: { tipo: string; consultaId: string | null; pacienteId: string; createdAt: Date } | null | undefined,
  consulta: { id: string; pacienteId: string },
  agora: Date = new Date(),
): boolean {
  return (
    !!d &&
    d.consultaId === consulta.id &&
    d.pacienteId === consulta.pacienteId &&
    (TIPOS_DOCUMENTO_LINK as readonly string[]).includes(d.tipo) &&
    d.createdAt.getTime() >= corteDocumentosRecentes(agora).getTime()
  );
}
