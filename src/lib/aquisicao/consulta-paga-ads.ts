/**
 * Conversão "Consulta paga" do Google Ads no navegador.
 *
 * Por que existe uma fila: depois do Stripe (checkout embutido) o paciente vê a
 * confirmação em `/pagamento/sucesso`, que fica na área logada. Lá a Google tag
 * NÃO é montada (regra das páginas permitidas: só `/`, `/consulta-video` e
 * `/entrar`). Então a tela de sucesso só ANOTA a consulta paga, e a conversão
 * sai na próxima página pública medida, com a tag já carregada depois do aceite.
 *
 * Regras do Jurídico (15/12/2026): a conversão leva SOMENTE `send_to` e
 * `transaction_id`. Sem valor, sem moeda, sem e-mail/telefone (nem em hash),
 * sem Enhanced Conversions e sem dado clínico. Só com consentimento de anúncios.
 *
 * Duplicidade: o `transaction_id` é `compra_<pagamentoId>` (id opaco do
 * pagamento, sem dado clínico). O Google Ads descarta conversões repetidas com
 * o mesmo `transaction_id`, e o navegador guarda os já enviados no
 * localStorage para não redisparar em recarga ou nova visita.
 */

export const CHAVE_CONSULTA_PAGA_PENDENTE = "bion-ads-consulta-paga-pendente";
export const CHAVE_CONSULTA_PAGA_ENVIADAS = "bion-ads-consulta-paga-enviadas";
/** Pendência velha não é enviada: o clique no anúncio já não seria atribuído. */
export const VALIDADE_PENDENTE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ENVIADAS = 50;

export type PendenteConsultaPaga = { transactionId: string; em: number };

/** `compra_<pagamentoId>`; null se o id não parece um id opaco. */
export function transactionIdConsultaPaga(pagamentoId: unknown): string | null {
  if (typeof pagamentoId !== "string") return null;
  const id = pagamentoId.trim();
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) return null;
  return `compra_${id}`;
}

function transactionIdValido(v: unknown): v is string {
  return typeof v === "string" && /^compra_[A-Za-z0-9_-]{6,80}$/.test(v);
}

/** Lê a lista de pendentes guardada; lixo vira lista vazia. */
export function lerPendentes(bruto: string | null, agora = Date.now()): PendenteConsultaPaga[] {
  if (!bruto) return [];
  try {
    const v = JSON.parse(bruto) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter(
      (p): p is PendenteConsultaPaga =>
        Boolean(p) &&
        typeof p === "object" &&
        transactionIdValido((p as PendenteConsultaPaga).transactionId) &&
        typeof (p as PendenteConsultaPaga).em === "number" &&
        agora - (p as PendenteConsultaPaga).em <= VALIDADE_PENDENTE_MS,
    );
  } catch {
    return [];
  }
}

/** Lê a lista de transaction_id já enviados; lixo vira lista vazia. */
export function lerEnviadas(bruto: string | null): string[] {
  if (!bruto) return [];
  try {
    const v = JSON.parse(bruto) as unknown;
    return Array.isArray(v) ? v.filter(transactionIdValido) : [];
  } catch {
    return [];
  }
}

/**
 * Acrescenta uma pendência, sem repetir e sem reabrir uma já enviada.
 * Devolve a nova lista (ou a mesma, se nada mudou).
 */
export function acrescentarPendente(
  pendentes: PendenteConsultaPaga[],
  enviadas: string[],
  transactionId: string,
  agora = Date.now(),
): PendenteConsultaPaga[] {
  if (!transactionIdValido(transactionId)) return pendentes;
  if (enviadas.includes(transactionId)) return pendentes;
  if (pendentes.some((p) => p.transactionId === transactionId)) return pendentes;
  return [...pendentes, { transactionId, em: agora }];
}

/** Registra enviados, sem repetir, guardando só os mais recentes. */
export function registrarEnviadas(enviadas: string[], novos: string[]): string[] {
  const lista = [...enviadas];
  for (const t of novos) if (transactionIdValido(t) && !lista.includes(t)) lista.push(t);
  return lista.slice(-MAX_ENVIADAS);
}

/**
 * Decide o que enviar. Só envia com consentimento, em página pública medida,
 * fora do app nativo e com destino do Ads (ID + rótulo) configurado.
 */
export function conversoesAEnviar(e: {
  pendentes: PendenteConsultaPaga[];
  enviadas: string[];
  consentiu: boolean;
  paginaPermitida: boolean;
  nativo: boolean;
  destinoAds: string | null;
}): string[] {
  if (!e.consentiu || !e.paginaPermitida || e.nativo || !e.destinoAds) return [];
  return e.pendentes.map((p) => p.transactionId).filter((t) => !e.enviadas.includes(t));
}

/**
 * Parâmetros da conversão: SOMENTE `send_to` e `transaction_id`.
 * Não acrescente valor, moeda, dados do usuário nem dados clínicos aqui.
 */
export function parametrosConversaoConsultaPaga(
  destinoAds: string,
  transactionId: string,
): { send_to: string; transaction_id: string } {
  return { send_to: destinoAds, transaction_id: transactionId };
}

function armazenamento(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Chamado pela tela de confirmação (`/pagamento/sucesso`) quando o servidor
 * mostra a consulta paga. Só anota, e só com consentimento de anúncios.
 * Não carrega nada do Google nessa tela.
 */
export function anotarConsultaPaga(pagamentoId: unknown, consentiu: boolean): boolean {
  if (!consentiu) return false;
  const t = transactionIdConsultaPaga(pagamentoId);
  const s = armazenamento();
  if (!t || !s) return false;
  try {
    const agora = Date.now();
    const pendentes = lerPendentes(s.getItem(CHAVE_CONSULTA_PAGA_PENDENTE), agora);
    const enviadas = lerEnviadas(s.getItem(CHAVE_CONSULTA_PAGA_ENVIADAS));
    const novos = acrescentarPendente(pendentes, enviadas, t, agora);
    if (novos === pendentes) return false;
    s.setItem(CHAVE_CONSULTA_PAGA_PENDENTE, JSON.stringify(novos));
    return true;
  } catch {
    return false;
  }
}

/**
 * Chamado pela Google tag depois de carregada numa página pública medida.
 * Envia `conversion` com só `send_to` e `transaction_id`, uma vez por pagamento.
 */
export function enviarConsultasPagasPendentes(e: {
  consentiu: boolean;
  paginaPermitida: boolean;
  nativo: boolean;
  destinoAds: string | null;
}): string[] {
  const s = armazenamento();
  if (!s || typeof window === "undefined" || typeof window.gtag !== "function") return [];
  try {
    const pendentes = lerPendentes(s.getItem(CHAVE_CONSULTA_PAGA_PENDENTE));
    const enviadas = lerEnviadas(s.getItem(CHAVE_CONSULTA_PAGA_ENVIADAS));
    const enviar = conversoesAEnviar({ pendentes, enviadas, ...e });
    if (!enviar.length || !e.destinoAds) {
      // Sem consentimento, descarta a fila: nada fica guardado para depois.
      if (!e.consentiu && pendentes.length) s.removeItem(CHAVE_CONSULTA_PAGA_PENDENTE);
      return [];
    }
    for (const t of enviar) {
      window.gtag("event", "conversion", parametrosConversaoConsultaPaga(e.destinoAds, t));
    }
    s.setItem(CHAVE_CONSULTA_PAGA_ENVIADAS, JSON.stringify(registrarEnviadas(enviadas, enviar)));
    s.removeItem(CHAVE_CONSULTA_PAGA_PENDENTE);
    return enviar;
  } catch {
    return [];
  }
}
