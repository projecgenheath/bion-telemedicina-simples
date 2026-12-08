/** Saúde da conta Stripe (admin). Rodar: bun test ./src/lib/server/stripe-saude.teste.ts */
import { expect, test } from "bun:test";
import { mascararConta, resumoSaude } from "./stripe-saude";

const contaBR = {
  id: "acct_1AbCdEfGhIjKlMn",
  country: "BR",
  default_currency: "brl",
  charges_enabled: false,
  payouts_enabled: false,
  details_submitted: true,
  requirements: { disabled_reason: "requirements.pending_verification", currently_due: [], eventually_due: ["x"], current_deadline: null },
  capabilities: { card_payments: "pending", transfers: "pending" },
} as never;

test("conta live BR em análise: não pronta, com avisos de cobrança e saque", () => {
  const s = resumoSaude(contaBR, { STRIPE_SECRET_KEY: "sk_live_x", STRIPE_WEBHOOK_SECRET: "w" });
  expect(s.modo).toBe("live");
  expect(s.prontaParaCobrar).toBe(false);
  expect(s.conta?.cobrancasHabilitadas).toBe(false);
  expect(s.conta?.motivoBloqueio).toBe("requirements.pending_verification");
  expect(s.avisos.some((a) => a.includes("não liberou cobranças"))).toBe(true);
  expect(s.avisos.some((a) => a.includes("saques"))).toBe(true);
});

test("conta live liberada: pronta", () => {
  const s = resumoSaude({ ...(contaBR as object), charges_enabled: true, payouts_enabled: true } as never, { STRIPE_SECRET_KEY: "sk_live_x", STRIPE_WEBHOOK_SECRET: "w" });
  expect([s.prontaParaCobrar, s.avisos]).toEqual([true, []]);
});

test("moeda da conta diferente da do app vira aviso; teste nunca fica 'pronta para cobrar'", () => {
  const s = resumoSaude({ ...(contaBR as object), default_currency: "usd", country: "US", charges_enabled: true } as never, { STRIPE_SECRET_KEY: "sk_test_x" });
  expect(s.prontaParaCobrar).toBe(false);
  expect(s.avisos.some((a) => a.includes("USD"))).toBe(true);
});

test("id mascarado e nenhum segredo na resposta", () => {
  expect(mascararConta("acct_1AbCdEfGhIjKlMn")).toBe("acct_…KlMn");
  const t = JSON.stringify(resumoSaude(contaBR, { STRIPE_SECRET_KEY: "sk_live_SEGREDO", STRIPE_WEBHOOK_SECRET: "whsec_OCULTO" }));
  expect(t.includes("SEGREDO") || t.includes("OCULTO") || t.includes("acct_1AbCdEfGhIjKlMn")).toBe(false);
});
