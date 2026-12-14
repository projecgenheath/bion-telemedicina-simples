/**
 * Regras puras da Google tag (Ads + GA4).
 *
 * Nada aqui toca `window` nem lê o ambiente: só valida o que veio do ambiente
 * ou do formulário, para o componente e os testes usarem a mesma regra.
 *
 * Regra de ouro: sem ID válido nada carrega. Um `AW-` ou `G-` mal copiado
 * vira `null` e a medição fica desligada, em vez de quebrar a página.
 */

/** ID da conta Google Ads: `AW-` e de 6 a 15 dígitos. */
export function idAds(valor: unknown): string | null {
  const t = typeof valor === "string" ? valor.trim() : "";
  return /^AW-\d{6,15}$/.test(t) ? t : null;
}

/** ID da propriedade GA4: `G-` e 4 a 20 caracteres em maiúscula/número. */
export function idGa4(valor: unknown): string | null {
  const t = typeof valor === "string" ? valor.trim().toUpperCase() : "";
  return /^G-[A-Z0-9]{4,20}$/.test(t) ? t : null;
}

/** Rótulo da conversão do Ads (o pedaço depois da barra em `AW-1/AbC`). */
export function rotuloConversao(valor: unknown): string | null {
  const t = typeof valor === "string" ? valor.trim() : "";
  return /^[A-Za-z0-9_-]{4,60}$/.test(t) ? t : null;
}

/** Destino da conversão do Ads. Sem ID ou sem rótulo não há destino. */
export function linkConversao(ads: string | null, rotulo: string | null): string | null {
  if (!ads || !rotulo) return null;
  return `${ads}/${rotulo}`;
}

/**
 * Estados do Consent Mode v2.
 *
 * Antes do aceite tudo fica negado; depois do aceite, liberado. O banner tem
 * uma escolha só (aceitar ou recusar a medição), então os quatro estados
 * andam juntos, como já acontece com o pixel da Meta.
 */
export function estadosConsentimento(aceito: boolean): {
  ad_storage: "granted" | "denied";
  ad_user_data: "granted" | "denied";
  ad_personalization: "granted" | "denied";
  analytics_storage: "granted" | "denied";
} {
  const v = aceito ? "granted" : "denied";
  return {
    ad_storage: v,
    ad_user_data: v,
    ad_personalization: v,
    analytics_storage: v,
  };
}

/** E-mail normalizado (minúsculo, sem espaço) ou null se não parecer e-mail. */
export function emailNormalizado(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const t = valor.trim().toLowerCase();
  if (t.length < 6 || t.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t) ? t : null;
}

/**
 * Telefone no formato que o Google espera no Enhanced Conversions: só dígitos,
 * com o código do país (55). Devolve null quando não dá para confiar.
 */
export function telefoneNormalizado(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const digitos = valor.replace(/\D/g, "");
  if (!digitos) return null;
  const comPais = digitos.startsWith("55") && digitos.length >= 12 ? digitos : `55${digitos}`;
  // 55 + DDD (2) + assinante (8 ou 9) = 12 ou 13 dígitos.
  return /^55\d{10,11}$/.test(comPais) ? comPais : null;
}

/** Nome do parâmetro de ambiente de cada rótulo de conversão. */
export const VARIAVEL_ROTULO = {
  generate_lead: "NEXT_PUBLIC_GOOGLE_ADS_LABEL_CADASTRO_INICIO",
  sign_up: "NEXT_PUBLIC_GOOGLE_ADS_LABEL_CADASTRO_CONCLUIDO",
  purchase: "NEXT_PUBLIC_GOOGLE_ADS_LABEL_CONSULTA_PAGA",
} as const;

export type EventoComConversao = keyof typeof VARIAVEL_ROTULO;

/** true quando o evento tem conversão de Ads prevista. */
export function eventoComConversao(nome: string): nome is EventoComConversao {
  return Object.prototype.hasOwnProperty.call(VARIAVEL_ROTULO, nome);
}

export type EntradaCompraGoogle = {
  pagamentoId: string;
  valor: number;
  /** Hash do id interno do paciente (o GA4 exige um `client_id`). */
  clienteId: string;
  emailHash?: string | null;
  telefoneHash?: string | null;
  gclid?: string | null;
  debug?: boolean;
};

/**
 * Corpo da compra enviada ao Measurement Protocol do GA4.
 *
 * Separado do `fetch` para poder ser testado: o `transaction_id` tem que ser
 * único e estável (`compra_<pagamentoId>`), o valor em BRL e nenhum dado
 * pessoal em claro. O e-mail e o telefone só entram já em hash.
 */
export function corpoCompraGoogle(entrada: EntradaCompraGoogle): Record<string, unknown> {
  const valor = Number.isFinite(entrada.valor) && entrada.valor > 0 ? entrada.valor : 0;
  const parametros: Record<string, unknown> = {
    transaction_id: `compra_${entrada.pagamentoId}`,
    value: Math.round(valor * 100) / 100,
    currency: "BRL",
    // O GA4 exige tempo de engajamento; aqui não existe sessão de navegador.
    engagement_time_msec: 1,
  };
  if (entrada.gclid) parametros.gclid = entrada.gclid;
  if (entrada.debug) parametros.debug_mode = true;

  const dadosUsuario: Record<string, string> = {};
  if (entrada.emailHash) dadosUsuario.sha256_email_address = entrada.emailHash;
  if (entrada.telefoneHash) dadosUsuario.sha256_phone_number = entrada.telefoneHash;

  return {
    client_id: entrada.clienteId,
    ...(Object.keys(dadosUsuario).length ? { user_data: dadosUsuario } : {}),
    events: [{ name: "purchase", params: parametros }],
  };
}
