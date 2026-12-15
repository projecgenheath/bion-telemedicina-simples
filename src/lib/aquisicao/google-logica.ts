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
 * Antes do aceite tudo fica negado. Depois do aceite, só `ad_storage` e
 * `analytics_storage` são liberados, para medir. `ad_personalization` e
 * `ad_user_data` ficam SEMPRE negados: nada de anúncio personalizado,
 * remarketing ou dados do usuário para anúncios (pedido do Alisson, 15/12).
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
    // Sempre negado: nenhum dado do usuário vai para anúncios.
    ad_user_data: "denied",
    // A personalização de anúncios fica sempre desligada: o consentimento é
    // só para medir (Política de Cookies v2), e o Google não permite
    // remarketing por saúde.
    ad_personalization: "denied",
    analytics_storage: v,
  };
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
  /** `gclid` do clique no anúncio do Google. */
  gclid?: string | null;
  /**
   * Identificador exigido pelo Measurement Protocol. É aleatório e novo a
   * cada envio: não vem do paciente e não liga duas compras.
   */
  clienteId: string;
  debug?: boolean;
};

/**
 * Corpo da compra enviada ao Measurement Protocol do GA4.
 *
 * Pedido do Alisson (15/12/2026): a conversão de compra leva SOMENTE o
 * `gclid`. Não vai valor, moeda, `transaction_id`, e-mail, telefone (nem em
 * hash) nem qualquer outro dado do usuário. Não há Enhanced Conversions.
 */
export function corpoCompraGoogle(entrada: EntradaCompraGoogle): Record<string, unknown> {
  const parametros: Record<string, unknown> = {};
  if (entrada.gclid) parametros.gclid = entrada.gclid;
  if (entrada.debug) parametros.debug_mode = true;

  return {
    client_id: entrada.clienteId,
    events: [{ name: "purchase", params: parametros }],
  };
}

/**
 * Endereço sem parâmetros nem âncora, para `page_location`/`page_referrer`.
 * Assim o Google nunca recebe `voltar`, ids ou parâmetros de campanha na URL.
 */
export function urlSemParametros(endereco: string | null | undefined): string {
  if (!endereco) return "";
  try {
    const u = new URL(endereco);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return `${u.origin}${u.pathname}`;
  } catch {
    return "";
  }
}
