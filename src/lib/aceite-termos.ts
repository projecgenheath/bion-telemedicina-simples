/**
 * Aceite dos Termos de Uso e da Política de Privacidade no cadastro, e o
 * opt-in (opcional) de marketing.
 *
 * Para publicar uma nova versão de um texto, troque só a constante de versão:
 * o cadastro passa a exigir e gravar a versão nova automaticamente.
 * Arquivo compartilhado (cliente e servidor): sem imports de servidor.
 */

export type PerfilAceite = "PACIENTE" | "MEDICO";

export const VERSAO_TERMOS_PACIENTE = "termos-paciente-v4-2026-12-09";
/** Termos do médico (src/conteudo/juridico/02-…), rota /termos-medico. */
export const VERSAO_TERMOS_MEDICO = "termos-medico-v4-2026-12-09";
export const VERSAO_PRIVACIDADE = "privacidade-v5-2026-12-15";
/** Texto provisório (minuta), aguardando revisão jurídica. */
export const VERSAO_MARKETING_OPTIN = "marketing-optin-v0-2026-10-21";

/** Versão dos termos exigida por perfil. */
export const VERSAO_TERMOS_POR_PERFIL: Record<PerfilAceite, string | null> = {
  PACIENTE: VERSAO_TERMOS_PACIENTE,
  MEDICO: VERSAO_TERMOS_MEDICO,
};

/** Rotas públicas (sem login) dos textos: src/app/termos-de-uso e src/app/politica-de-privacidade. */
export const URL_TERMOS_PACIENTE = "/termos-de-uso";
export const URL_POLITICA_PRIVACIDADE = "/politica-de-privacidade";
/** Rota pública (sem login) do texto do médico + anexos I–III: src/app/termos-medico. */
export const URL_TERMOS_MEDICO = "/termos-medico";
export const URL_TERMOS_POR_PERFIL: Record<PerfilAceite, string> = {
  PACIENTE: URL_TERMOS_PACIENTE,
  MEDICO: URL_TERMOS_MEDICO,
};

/**
 * Documento oficial dos Termos do médico (src/conteudo/juridico): a página
 * pública /termos-medico renderiza estes arquivos com VERSAO_TERMOS_MEDICO, e o
 * portão de aceite (GuardaAceiteTermos) grava essa mesma versão. Uma fonte só:
 * trocar a constante de versão e o arquivo troca a página e o aceite juntos.
 */
export const ARQUIVOS_TERMOS_MEDICO: readonly string[] = ["02-termos-medico-contrato-intermediacao.md"];

/**
 * Partes do id de versão: "termos-medico-v2.1-2026-11-03" → número "2.1" e
 * data ISO "2026-11-03". Sem padrão reconhecido: número "0" e data null.
 */
export function partesVersao(versao: string): { numero: string; dataIso: string | null } {
  const m = /-v(\d+(?:\.\d+)*)-(\d{4}-\d{2}-\d{2})$/.exec(versao);
  if (m) return { numero: m[1], dataIso: m[2] };
  return { numero: /-v(\d+(?:\.\d+)*)-/.exec(versao)?.[1] ?? "0", dataIso: null };
}

/** AAAA-MM-DD → DD/MM/AAAA. */
export function dataBr(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

/**
 * Rótulo único de versão, usado na página pública e no portão de aceite:
 * "v2.1, versão de 03/11/2026". `dataIso` só para documentos cuja data
 * publicada não está no id (páginas do paciente e da privacidade).
 */
export function rotuloVersao(versao: string, dataIso?: string | null): string {
  const p = partesVersao(versao);
  const data = dataIso ?? p.dataIso;
  return data ? `v${p.numero}, versão de ${dataBr(data)}` : `v${p.numero}`;
}

export const TEXTO_ACEITE_TERMOS = "Li e aceito os Termos de Uso e a Política de Privacidade";
/** Minuta (provisório) — versão VERSAO_MARKETING_OPTIN. */
export const TEXTO_MARKETING_OPTIN =
  "Quero receber novidades e ofertas da BION por e-mail, push e WhatsApp. Posso cancelar quando quiser no meu perfil.";

/** Prefixo `CONSENTIMENTO_` mantém os registros fora do descarte de 5 anos. */
export const ACAO_AUDIT_ACEITE_TERMOS = "CONSENTIMENTO_TERMOS_ACEITOS";
export const ACAO_AUDIT_MARKETING_ACEITO = "CONSENTIMENTO_MARKETING_ACEITO";
export const ACAO_AUDIT_MARKETING_REVOGADO = "CONSENTIMENTO_MARKETING_REVOGADO";

export const PREFIXO_FINALIDADE_TERMOS = "Aceite dos Termos de Uso";
export const PREFIXO_FINALIDADE_PRIVACIDADE = "Aceite da Política de Privacidade";
export const PREFIXO_FINALIDADE_MARKETING = "Opt-in de marketing (e-mail, push e WhatsApp)";

export interface AceiteTermosPayload {
  aceito: boolean;
  versaoTermos: string;
  versaoPrivacidade: string;
  /** Opcional e separado dos termos: só vem quando o paciente marcou. */
  marketing?: { aceito: boolean; versao: string };
}

/** Payload do cliente para o perfil. Lança erro se o perfil ainda não tem termos. */
export function aceiteTermosPayload(perfil: PerfilAceite, marketing = false): AceiteTermosPayload {
  const versaoTermos = VERSAO_TERMOS_POR_PERFIL[perfil];
  if (!versaoTermos) throw new Error(`Termos de uso do perfil ${perfil} ainda não definidos.`);
  return {
    aceito: true,
    versaoTermos,
    versaoPrivacidade: VERSAO_PRIVACIDADE,
    ...(marketing ? { marketing: { aceito: true, versao: VERSAO_MARKETING_OPTIN } } : {}),
  };
}

export const ERRO_ACEITE_TERMOS =
  "Para criar a conta, é preciso aceitar os Termos de Uso e a Política de Privacidade.";
export const ERRO_VERSAO_TERMOS =
  "Os Termos de Uso ou a Política de Privacidade foram atualizados. Recarregue a página e aceite a versão atual.";
export const ERRO_TERMOS_PERFIL_INDEFINIDO =
  "Os Termos de Uso deste tipo de conta ainda não estão disponíveis. Tente novamente mais tarde.";
export const ERRO_ACEITE_TERMOS_ATUALIZACAO =
  "Para continuar, é preciso aceitar os Termos de Uso e a Política de Privacidade.";
export const ERRO_VERSAO_MARKETING =
  "O texto das novidades e ofertas foi atualizado. Recarregue a página e tente de novo.";

export interface AceiteValidado {
  versaoTermos: string;
  versaoPrivacidade: string;
  marketing: boolean;
}

/**
 * Valida o aceite enviado pelo cliente. Exige `aceito === true` e as versões
 * vigentes exatas. Marketing é opcional: ausente ou `aceito !== true` = não.
 */
export function validarAceiteTermos(
  perfil: PerfilAceite,
  valor: unknown,
): { ok: true; valor: AceiteValidado } | { ok: false; erro: string } {
  const versaoTermosEsperada = VERSAO_TERMOS_POR_PERFIL[perfil];
  if (!versaoTermosEsperada) return { ok: false, erro: ERRO_TERMOS_PERFIL_INDEFINIDO };
  if (!valor || typeof valor !== "object") return { ok: false, erro: ERRO_ACEITE_TERMOS };
  const v = valor as Record<string, unknown>;
  if (v.aceito !== true) return { ok: false, erro: ERRO_ACEITE_TERMOS };
  if (typeof v.versaoTermos !== "string" || typeof v.versaoPrivacidade !== "string") {
    return { ok: false, erro: ERRO_ACEITE_TERMOS };
  }
  if (v.versaoTermos !== versaoTermosEsperada || v.versaoPrivacidade !== VERSAO_PRIVACIDADE) {
    return { ok: false, erro: ERRO_VERSAO_TERMOS };
  }
  let marketing = false;
  const m = v.marketing as Record<string, unknown> | undefined | null;
  if (m && typeof m === "object" && m.aceito === true) {
    if (m.versao !== VERSAO_MARKETING_OPTIN) return { ok: false, erro: ERRO_VERSAO_MARKETING };
    marketing = true;
  }
  return { ok: true, valor: { versaoTermos: v.versaoTermos, versaoPrivacidade: v.versaoPrivacidade, marketing } };
}

/** Finalidades gravadas na tabela de consentimentos (uma linha por documento). */
export function finalidadeTermos(versao: string) {
  return `${PREFIXO_FINALIDADE_TERMOS} (versão ${versao})`;
}
export function finalidadePrivacidade(versao: string) {
  return `${PREFIXO_FINALIDADE_PRIVACIDADE} (versão ${versao})`;
}
export function finalidadeMarketing(aceito: boolean, versao = VERSAO_MARKETING_OPTIN) {
  return `${PREFIXO_FINALIDADE_MARKETING}: ${aceito ? "aceito" : "revogado"} (versão ${versao})`;
}

/** Estado do opt-in a partir do último registro (null = nunca aceitou). */
export function marketingAtivo(ultimo: { aceito: boolean } | null | undefined): boolean {
  return !!ultimo?.aceito;
}

/**
 * Aceite pendente (genérico por perfil — MEDICO, PACIENTE…): falta a linha
 * dos termos do perfil OU da privacidade vigentes. Recebe as finalidades já gravadas (aceito = true) do usuário.
 */
export function aceitePendente(perfil: PerfilAceite, finalidadesAceitas: readonly string[]): boolean {
  const versaoTermos = VERSAO_TERMOS_POR_PERFIL[perfil];
  if (!versaoTermos) return false;
  const tem = new Set(finalidadesAceitas);
  return !tem.has(finalidadeTermos(versaoTermos)) || !tem.has(finalidadePrivacidade(VERSAO_PRIVACIDADE));
}

/** 403 das rotas de agendar/renovar quando falta o aceite vigente (paciente). */
export const CODIGO_ACEITE_TERMOS_PENDENTE = "ACEITE_TERMOS_PENDENTE";
/** Texto único (servidor e telas) do bloqueio por falta de aceite. */
export const ERRO_ACEITE_TERMOS_PENDENTE = "Para pedir uma nova consulta ou renovação, aceite os termos atualizados.";
/** Mensagem a mostrar para uma resposta de erro: o texto fixo quando é o bloqueio de aceite. */
export function mensagemRecusa(json: { erro?: unknown; codigo?: unknown } | null | undefined, padrao: string): string {
  if (json?.codigo === CODIGO_ACEITE_TERMOS_PENDENTE) return ERRO_ACEITE_TERMOS_PENDENTE;
  return typeof json?.erro === "string" && json.erro ? json.erro : padrao;
}

/** A resposta do servidor é o bloqueio por falta de aceite dos termos vigentes? */
export function ehRecusaAceiteTermos(json: { codigo?: unknown; erro?: unknown } | null | undefined): boolean {
  if (!json) return false;
  return json.codigo === CODIGO_ACEITE_TERMOS_PENDENTE || json.erro === ERRO_ACEITE_TERMOS_PENDENTE;
}

/** sessionStorage: paciente escolheu "Agora não" nesta sessão do navegador. */
export const CHAVE_RECUSA_TERMOS = "bion:aceite-termos:recusado";
/** Apaga a recusa (logout e aceite registrado). Sem storage: não faz nada. */
export function limparRecusaTermos(): void {
  try {
    if (typeof window !== "undefined") window.sessionStorage.removeItem(CHAVE_RECUSA_TERMOS);
  } catch {
    /* storage indisponível */
  }
}
