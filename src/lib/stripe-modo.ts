/* ------------------------------------------------------------------ */
/* Modo do Stripe (teste ou live) — regras puras, sem SDK e sem banco. */
/* Testes: bun test ./src/lib/stripe-modo.teste.ts                     */
/* ------------------------------------------------------------------ */

/**
 * O modo vem SÓ das variáveis de ambiente: a chave secreta decide.
 * - sk_test_ / rk_test_  → "teste" (tudo como antes);
 * - sk_live_ / rk_live_  → "live" (cobrança real).
 *
 * Salvaguardas (nunca devolvem nem registram o valor de uma chave):
 * - mistura de chaves é recusada: chave pública (pk_) de outro modo que a
 *   secreta, ou chave secreta com prefixo desconhecido;
 * - o segredo do webhook (whsec_) não diz o modo; a mistura é pega no
 *   próprio evento (event.livemode diferente do modo da chave → recusado,
 *   ver eventoDoModoCerto);
 * - em live, STRIPE_MOEDA diferente de brl BLOQUEIA (a conta de teste é USD;
 *   esquecer a variável cobraria em dólar) e STRIPE_CONNECT_PAIS diferente de
 *   BR vira aviso para o admin (a conta live é brasileira).
 */

type Env = Record<string, string | undefined>;

export type ModoStripe = "teste" | "live";
export type ClasseChave = "ausente" | "teste" | "live" | "outra";

/** Classe da chave SECRETA (sk_/rk_). */
export function classeChaveSecreta(chave: string | undefined | null): ClasseChave {
  const c = (chave ?? "").trim();
  if (!c) return "ausente";
  if (c.startsWith("sk_live_") || c.startsWith("rk_live_")) return "live";
  if (c.startsWith("sk_test_") || c.startsWith("rk_test_")) return "teste";
  return "outra";
}

/** Classe da chave PÚBLICA (pk_). */
export function classeChavePublica(chave: string | undefined | null): ClasseChave {
  const c = (chave ?? "").trim();
  if (!c) return "ausente";
  if (c.startsWith("pk_live_")) return "live";
  if (c.startsWith("pk_test_")) return "teste";
  return "outra";
}

/** Chave pública configurada (nome novo primeiro; NEXT_PUBLIC_ aceito por compatibilidade). */
export function chavePublicaBruta(env: Env = process.env): string {
  return (env.STRIPE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "").trim();
}

/** Modo da chave secreta; null sem chave ou com prefixo desconhecido. */
export function modoStripe(env: Env = process.env): ModoStripe | null {
  const c = classeChaveSecreta(env.STRIPE_SECRET_KEY);
  return c === "live" || c === "teste" ? c : null;
}

export type CodigoProblema =
  | "chave_secreta_desconhecida"
  | "chave_publica_desconhecida"
  | "chave_publica_outro_modo"
  | "webhook_sem_segredo"
  | "moeda_nao_brl"
  | "pais_nao_br";

export type ProblemaChave = { codigo: CodigoProblema; texto: string };

export type ConferenciaChaves = {
  modo: ModoStripe | null;
  classeSecreta: ClasseChave;
  classePublica: ClasseChave;
  /** Problemas que BLOQUEIAM o uso do Stripe (mistura/prefixo errado). */
  bloqueios: ProblemaChave[];
  /** Avisos que não bloqueiam, mas o admin precisa ver. */
  avisos: ProblemaChave[];
  webhookConfigurado: boolean;
  webhookConnectConfigurado: boolean;
};

/**
 * Confere as variáveis do Stripe sem nunca expor valores.
 * Sem chave secreta: nada bloqueia (o Stripe só não é usado).
 */
export function conferirChavesStripe(env: Env = process.env): ConferenciaChaves {
  const classeSecreta = classeChaveSecreta(env.STRIPE_SECRET_KEY);
  const classePublica = classeChavePublica(chavePublicaBruta(env));
  const modo = classeSecreta === "live" || classeSecreta === "teste" ? classeSecreta : null;
  const bloqueios: ProblemaChave[] = [];
  const avisos: ProblemaChave[] = [];

  if (classeSecreta === "outra") {
    bloqueios.push({ codigo: "chave_secreta_desconhecida", texto: "STRIPE_SECRET_KEY não começa com sk_test_, rk_test_, sk_live_ nem rk_live_." });
  }
  if (classePublica === "outra") {
    bloqueios.push({ codigo: "chave_publica_desconhecida", texto: "STRIPE_PUBLISHABLE_KEY não começa com pk_test_ nem pk_live_." });
  }
  if (modo && (classePublica === "teste" || classePublica === "live") && classePublica !== modo) {
    bloqueios.push({
      codigo: "chave_publica_outro_modo",
      texto: `Chave secreta de ${modo === "live" ? "live" : "teste"} com chave pública de ${classePublica === "live" ? "live" : "teste"}. Troque as duas juntas.`,
    });
  }

  const webhookConfigurado = !!env.STRIPE_WEBHOOK_SECRET?.trim();
  const webhookConnectConfigurado = !!(env.STRIPE_WEBHOOK_SECRET_CONNECT ?? env.STRIPE_CONNECT_WEBHOOK_SECRET)?.trim();
  if (modo === "live") {
    if (!webhookConfigurado) {
      avisos.push({ codigo: "webhook_sem_segredo", texto: "Modo live sem STRIPE_WEBHOOK_SECRET: os pagamentos não seriam confirmados." });
    }
    const moeda = (env.STRIPE_MOEDA ?? "brl").trim().toLowerCase();
    // Bloqueia: a conta de teste é USD e esquecer STRIPE_MOEDA cobraria o paciente em dólar.
    if (moeda !== "brl") bloqueios.push({ codigo: "moeda_nao_brl", texto: `Modo live com STRIPE_MOEDA=${moeda}. A conta live é brasileira: use brl ou apague a variável.` });
    const pais = (env.STRIPE_CONNECT_PAIS ?? "BR").trim().toUpperCase();
    if (pais && pais !== "BR") avisos.push({ codigo: "pais_nao_br", texto: `Modo live com STRIPE_CONNECT_PAIS=${pais}. Use BR ou apague a variável.` });
  }
  return { modo, classeSecreta, classePublica, bloqueios, avisos, webhookConfigurado, webhookConnectConfigurado };
}

/** true = recusar o uso do Stripe (chaves misturadas ou prefixo desconhecido). */
export function chavesStripeBloqueadas(env: Env = process.env): boolean {
  return conferirChavesStripe(env).bloqueios.length > 0;
}

/**
 * O evento (já com assinatura válida) é do mesmo modo da chave secreta?
 * Ex.: whsec de um endpoint de teste com sk_live → eventos livemode=false
 * chegariam assinados; são recusados para não confirmar pagamento de teste
 * em produção (nem o contrário).
 */
export function eventoDoModoCerto(livemode: boolean | undefined | null, env: Env = process.env): boolean {
  const modo = modoStripe(env);
  if (!modo) return false;
  return (modo === "live") === !!livemode;
}
