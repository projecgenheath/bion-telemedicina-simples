/**
 * Consentimento de medição de anúncios (LGPD).
 *
 * Nada de pixel, atribuição ou envio de conversão acontece antes de um "sim"
 * explícito. A escolha fica no aparelho, versionada: quando o texto/versão
 * mudar, o banner pergunta de novo. Recusar é tão fácil quanto aceitar.
 */

export const CHAVE_CONSENTIMENTO = "bion-consentimento-marketing";
export const VERSAO_CONSENTIMENTO = "2026-12-11";
export const EVENTO_CONSENTIMENTO = "bion:consentimento-marketing";
export const EVENTO_META = "bion:meta";
export const EVENTO_GOOGLE = "bion:google";

export type ConsentimentoMarketing = {
  versao: string;
  aceito: boolean;
  em: number;
};

function armazenamento(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Lê a escolha salva; versão antiga conta como "ainda não decidiu". */
export function lerConsentimentoMarketing(): ConsentimentoMarketing | null {
  const s = armazenamento();
  if (!s) return null;
  try {
    const bruto = s.getItem(CHAVE_CONSENTIMENTO);
    if (!bruto) return null;
    const v = JSON.parse(bruto) as Record<string, unknown>;
    if (v.versao !== VERSAO_CONSENTIMENTO || typeof v.aceito !== "boolean") return null;
    const em = typeof v.em === "number" && Number.isFinite(v.em) ? v.em : 0;
    return { versao: VERSAO_CONSENTIMENTO, aceito: v.aceito, em };
  } catch {
    return null;
  }
}

/** O usuário aceitou a versão vigente de medição de anúncios? */
export function consentimentoMarketingAtivo(): boolean {
  return lerConsentimentoMarketing()?.aceito === true;
}

/**
 * Instantâneo estável para `useSyncExternalStore`: só primitivos, para o React
 * comparar sem laço. `null` = ainda não decidiu (mostra o banner).
 */
export function instantaneoConsentimento(): "aceito" | "recusado" | null {
  const c = lerConsentimentoMarketing();
  return c === null ? null : c.aceito ? "aceito" : "recusado";
}

/** Assina a escolha (mesma aba e outras abas). Devolve o cancelamento. */
export function assinarConsentimento(ouvir: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const aoMudar = () => ouvir();
  window.addEventListener(EVENTO_CONSENTIMENTO, aoMudar);
  window.addEventListener("storage", aoMudar);
  return () => {
    window.removeEventListener(EVENTO_CONSENTIMENTO, aoMudar);
    window.removeEventListener("storage", aoMudar);
  };
}

/** Salva a escolha e avisa quem estiver ouvindo (banner, pixel). */
export function salvarConsentimentoMarketing(aceito: boolean, agora = Date.now()): ConsentimentoMarketing {
  const valor: ConsentimentoMarketing = {
    versao: VERSAO_CONSENTIMENTO,
    aceito,
    em: Number.isFinite(agora) ? agora : Date.now(),
  };
  const s = armazenamento();
  if (s) {
    try {
      s.setItem(CHAVE_CONSENTIMENTO, JSON.stringify(valor));
    } catch {
      /* storage bloqueado: a escolha vale só para esta página */
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENTO_CONSENTIMENTO, { detail: valor }));
  }
  return valor;
}