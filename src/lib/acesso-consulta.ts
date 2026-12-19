/**
 * Regras puras do link/QR Code de acesso do paciente sem conta (B2B PR 3).
 * Isomórfico e sem acesso a banco — usado pelas APIs da clínica, pelo
 * comprovante imprimível e pelos testes unitários.
 *
 * Travas de sigilo/privacidade (Alisson + Jurídico):
 *  - Token opaco longo (32 bytes base64url) na URL /c/<token>, sem ID/CPF/nome;
 *  - Expiração curta de 15 dias após a consulta (ou 15 dias de agora, o maior);
 *  - Comprovante por whitelist estrita: SEM CPF, SEM especialidade, SEM motivo.
 */

export const DIAS_EXPIRACAO_ACESSO = 15;
export const ORIGEM_LINK_ACESSO_PADRAO = "https://bionsaude.app";

export const AVISO_SIGILO_COMPROVANTE =
  "Documento pessoal e intransferível. Contém acesso à sua teleconsulta e documentos médicos. Não compartilhe este QR Code nem o link com terceiros.";

export const INSTRUCOES_COMPROVANTE: readonly string[] = [
  "No horário agendado, aponte a câmera do celular para o QR Code ou abra o link abaixo.",
  "Tenha em mãos seu CPF e data de nascimento para acessar a sala de vídeo.",
  "Após a consulta, use o mesmo QR Code ou link para baixar receitas e atestados enquanto estiver válido.",
];

export const HEADERS_SEGURANCA_ACESSO: Record<string, string> = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export type StatusAcessoConsulta =
  | "ativo"
  | "expirado"
  | "revogado"
  | "bloqueado"
  | "sem_link";

export type ResumoAcessoConsultaDTO = {
  status: StatusAcessoConsulta;
  expiraEm: string | null;
  revogadoEm: string | null;
  bloqueadoAte: string | null;
  tentativasFalhas: number;
  ultimoAcessoEm: string | null;
};

export type ComprovanteConsultaDTO = {
  consultaId: string;
  clinicaNome: string;
  medicoNome: string;
  medicoCrm: string;
  data: string; // YYYY-MM-DD
  horario: string; // HH:MM
  pacienteNome: string;
  linkAcesso: string;
  qrCodeDataUrl: string;
  expiraEm: string; // ISO
  avisoSigilo: string;
  instrucoes: readonly string[];
};

const MS_DIA = 24 * 60 * 60 * 1000;

/** URL canônica de acesso do paciente (somente token opaco no path). */
export function montarUrlAcessoConsulta(
  token: string,
  origem: string = ORIGEM_LINK_ACESSO_PADRAO,
): string {
  const base = origem.replace(/\/+$/, "") || ORIGEM_LINK_ACESSO_PADRAO;
  return `${base}/c/${token}`;
}

/**
 * Expiração curta padrão: 15 dias após a data/horário da consulta ou 15 dias
 * a partir de agora — o que for maior (inclusive ao reemitir).
 */
export function calcularExpiracaoAcesso(
  dataConsulta: Date,
  agora: Date = new Date(),
  dias: number = DIAS_EXPIRACAO_ACESSO,
): Date {
  const baseMs = Math.max(dataConsulta.getTime(), agora.getTime());
  return new Date(baseMs + dias * MS_DIA);
}

export function classificarStatusAcesso(
  acesso: {
    expiraEm: Date | string;
    revogadoEm?: Date | string | null;
    bloqueadoAte?: Date | string | null;
  } | null | undefined,
  agora: Date = new Date(),
): StatusAcessoConsulta {
  if (!acesso) return "sem_link";
  if (acesso.revogadoEm) return "revogado";
  const agoraMs = agora.getTime();
  if (acesso.bloqueadoAte) {
    const blqMs =
      acesso.bloqueadoAte instanceof Date
        ? acesso.bloqueadoAte.getTime()
        : Date.parse(acesso.bloqueadoAte);
    if (Number.isFinite(blqMs) && blqMs > agoraMs) return "bloqueado";
  }
  const expMs =
    acesso.expiraEm instanceof Date ? acesso.expiraEm.getTime() : Date.parse(acesso.expiraEm);
  if (!Number.isFinite(expMs) || expMs <= agoraMs) return "expirado";
  return "ativo";
}

function isoOuNull(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : v;
}

/** Resumo seguro do AcessoConsulta para listagem na clínica (nunca expõe token nem hash). */
export function resumoAcessoConsulta(
  acesso: {
    expiraEm: Date | string;
    revogadoEm?: Date | string | null;
    bloqueadoAte?: Date | string | null;
    tentativasFalhas: number;
    ultimoAcessoEm?: Date | string | null;
  } | null | undefined,
  agora: Date = new Date(),
): ResumoAcessoConsultaDTO {
  if (!acesso) {
    return {
      status: "sem_link",
      expiraEm: null,
      revogadoEm: null,
      bloqueadoAte: null,
      tentativasFalhas: 0,
      ultimoAcessoEm: null,
    };
  }
  return {
    status: classificarStatusAcesso(acesso, agora),
    expiraEm: isoOuNull(acesso.expiraEm),
    revogadoEm: isoOuNull(acesso.revogadoEm),
    bloqueadoAte: isoOuNull(acesso.bloqueadoAte),
    tentativasFalhas: acesso.tentativasFalhas ?? 0,
    ultimoAcessoEm: isoOuNull(acesso.ultimoAcessoEm),
  };
}

/**
 * Monta o payload do comprovante imprimível por WHITELIST ESTRITA.
 * Nunca inclui CPF, especialidade, motivo da consulta ou qualquer dado clínico.
 */
export function montarComprovanteConsulta(entrada: {
  consultaId: string;
  clinicaNome: string;
  medicoNome: string;
  medicoCrm: string;
  data: string;
  horario: string;
  pacienteNome: string;
  linkAcesso: string;
  qrCodeDataUrl: string;
  expiraEm: Date | string;
}): ComprovanteConsultaDTO {
  return {
    consultaId: entrada.consultaId,
    clinicaNome: entrada.clinicaNome,
    medicoNome: entrada.medicoNome,
    medicoCrm: entrada.medicoCrm,
    data: entrada.data,
    horario: entrada.horario,
    pacienteNome: entrada.pacienteNome,
    linkAcesso: entrada.linkAcesso,
    qrCodeDataUrl: entrada.qrCodeDataUrl,
    expiraEm:
      entrada.expiraEm instanceof Date ? entrada.expiraEm.toISOString() : entrada.expiraEm,
    avisoSigilo: AVISO_SIGILO_COMPROVANTE,
    instrucoes: [...INSTRUCOES_COMPROVANTE],
  };
}
