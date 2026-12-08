import type Stripe from "stripe";
import { conferirChavesStripe, type ModoStripe } from "@/lib/stripe-modo";

/**
 * Saúde da conta Stripe da BION (plataforma), só leitura, para o admin.
 * Lê a própria conta (accounts.retrieveCurrent). Nunca devolve chave nem
 * segredo; o id da conta sai mascarado.
 */
export type SaudeStripe = {
  modo: ModoStripe | null;
  bloqueios: string[];
  avisos: string[];
  conta: null | {
    id: string;
    pais: string | null;
    moedaPadrao: string | null;
    cobrancasHabilitadas: boolean;
    saquesHabilitados: boolean;
    dadosEnviados: boolean;
    motivoBloqueio: string | null;
    pendenciasAgora: number;
    pendenciasFuturas: number;
    prazoPendencias: string | null;
    cartao: string | null;
    transferencias: string | null;
  };
  /** Pode cobrar de verdade agora: modo live, sem bloqueio e conta com cobranças habilitadas. */
  prontaParaCobrar: boolean;
  erro: string | null;
};

/** acct_1AbCdEf… → acct_…dEf (só para reconhecer, sem expor o id inteiro). */
export function mascararConta(id: string | null | undefined): string {
  const v = (id ?? "").trim();
  if (!v) return "";
  return v.length <= 9 ? v : `${v.slice(0, 5)}…${v.slice(-4)}`;
}

type ContaLida = Pick<Stripe.Account, "id" | "country" | "default_currency" | "charges_enabled" | "payouts_enabled" | "details_submitted"> & {
  requirements?: Pick<Stripe.Account.Requirements, "disabled_reason" | "currently_due" | "eventually_due" | "current_deadline"> | null;
  capabilities?: Stripe.Account.Capabilities | null;
};

export function resumoSaude(conta: ContaLida | null, env: Record<string, string | undefined> = process.env, erro: string | null = null): SaudeStripe {
  const conf = conferirChavesStripe(env);
  const avisos = conf.avisos.map((a) => a.texto);
  let c: SaudeStripe["conta"] = null;
  if (conta) {
    c = {
      id: mascararConta(conta.id),
      pais: conta.country ?? null,
      moedaPadrao: conta.default_currency ?? null,
      cobrancasHabilitadas: !!conta.charges_enabled,
      saquesHabilitados: !!conta.payouts_enabled,
      dadosEnviados: !!conta.details_submitted,
      motivoBloqueio: conta.requirements?.disabled_reason ?? null,
      pendenciasAgora: conta.requirements?.currently_due?.length ?? 0,
      pendenciasFuturas: conta.requirements?.eventually_due?.length ?? 0,
      prazoPendencias: conta.requirements?.current_deadline ? new Date(conta.requirements.current_deadline * 1000).toISOString() : null,
      cartao: conta.capabilities?.card_payments ?? null,
      transferencias: conta.capabilities?.transfers ?? null,
    };
    const moeda = (env.STRIPE_MOEDA ?? "brl").trim().toLowerCase();
    if (c.moedaPadrao && c.moedaPadrao !== moeda) avisos.push(`A moeda da conta é ${c.moedaPadrao.toUpperCase()} e o app cobra em ${moeda.toUpperCase()}.`);
    if (conf.modo === "live" && c.pais && c.pais !== "BR") avisos.push(`A conta live é do país ${c.pais}, não do Brasil.`);
    if (conf.modo === "live" && !c.cobrancasHabilitadas) avisos.push("O Stripe ainda não liberou cobranças nesta conta (em análise ou com pendências).");
    if (conf.modo === "live" && !c.saquesHabilitados) avisos.push("O Stripe ainda não liberou saques nesta conta.");
  }
  return {
    modo: conf.modo,
    bloqueios: conf.bloqueios.map((b) => b.texto),
    avisos,
    conta: c,
    prontaParaCobrar: conf.modo === "live" && conf.bloqueios.length === 0 && !!c?.cobrancasHabilitadas,
    erro,
  };
}
