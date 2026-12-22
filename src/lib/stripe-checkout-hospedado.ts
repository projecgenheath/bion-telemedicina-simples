import type Stripe from "stripe";
import { parametrosSessao, type EntradaSessao } from "./stripe-checkout-logica";

/** Para onde a página do Stripe devolve o paciente sem conta. */
export type VoltasCheckout = { sucesso: string; cancelado: string };

/**
 * Mesma cobrança de parametrosSessao (valor, taxa, metadata, métodos), na
 * página do Stripe em vez do formulário embutido. EXCLUSIVO do link do
 * paciente sem conta (/c/<token>): no app o paciente nunca sai da BION, e o
 * teste de stripe-checkout-logica garante isso. Por isso mora em outro arquivo.
 */
export function parametrosSessaoHospedada(e: EntradaSessao, voltas: VoltasCheckout) {
  const { ui_mode, redirect_on_completion, return_url, ...cobranca } = parametrosSessao(e);
  void [ui_mode, redirect_on_completion, return_url]; // só existem no modo embutido
  return {
    ...cobranca,
    ui_mode: "hosted_page" as const,
    success_url: voltas.sucesso,
    cancel_url: voltas.cancelado,
  } satisfies Stripe.Checkout.SessionCreateParams;
}
