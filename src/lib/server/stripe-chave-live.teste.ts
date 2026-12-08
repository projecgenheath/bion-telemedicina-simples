/**
 * Modo live liberado na fábrica stripe() (a trava antiga saiu em 12/2026) e
 * salvaguardas: chaves misturadas são recusadas antes de qualquer requisição.
 * Rodar: bun --conditions=react-server test ./src/lib/server/stripe-chave-live.teste.ts
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test } from "bun:test";
import { ChavesStripeBloqueadasError, enviarReembolsoStripe, exigirChavesCoerentes, stripe } from "./stripe";

const NOMES = ["STRIPE_SECRET_KEY", "STRIPE_PUBLISHABLE_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "STRIPE_MOEDA", "STRIPE_WEBHOOK_SECRET"] as const;
const original = Object.fromEntries(NOMES.map((n) => [n, process.env[n]]));
afterEach(() => {
  for (const n of NOMES) {
    if (original[n] === undefined) delete process.env[n];
    else process.env[n] = original[n];
  }
});
function env(v: Partial<Record<(typeof NOMES)[number], string>>) {
  for (const n of NOMES) delete process.env[n];
  Object.assign(process.env, v);
}

describe("fábrica stripe()", () => {
  test.each(["sk_live_x", "rk_live_x", "  sk_live_x "])("live coerente funciona com %p", (k) => {
    env({ STRIPE_SECRET_KEY: k, STRIPE_PUBLISHABLE_KEY: "pk_live_y" });
    expect(stripe()).toBeTruthy();
    expect(exigirChavesCoerentes().modo).toBe("live");
  });
  test.each(["sk_test_x", "rk_test_x"])("teste continua igual com %p", (k) => {
    env({ STRIPE_SECRET_KEY: k });
    expect(stripe()).toBeTruthy();
    expect(exigirChavesCoerentes().modo).toBe("teste");
  });
  test("sk_live com pk_test: recusa antes de criar o cliente", () => {
    env({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PUBLISHABLE_KEY: "pk_test_y" });
    expect(() => stripe()).toThrow(ChavesStripeBloqueadasError);
  });
  test("sk_test com pk_live (nome NEXT_PUBLIC_): recusa", () => {
    env({ STRIPE_SECRET_KEY: "sk_test_x", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_y" });
    expect(() => stripe()).toThrow(ChavesStripeBloqueadasError);
  });
  test("live com STRIPE_MOEDA=usd: recusa (não cobrar em dólar)", () => {
    env({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_MOEDA: "usd" });
    expect(() => stripe()).toThrow(ChavesStripeBloqueadasError);
  });
  test("prefixo desconhecido: recusa", () => {
    env({ STRIPE_SECRET_KEY: "chave_qualquer" });
    expect(() => stripe()).toThrow(ChavesStripeBloqueadasError);
  });
  test("cliente em cache não escapa da conferência quando as chaves ficam misturadas", () => {
    env({ STRIPE_SECRET_KEY: "sk_test_x" });
    stripe();
    process.env.STRIPE_PUBLISHABLE_KEY = "pk_live_y";
    expect(() => stripe()).toThrow(ChavesStripeBloqueadasError);
  });
  test("a mensagem do erro nunca traz o valor da chave", () => {
    env({ STRIPE_SECRET_KEY: "sk_live_SEGREDO123", STRIPE_PUBLISHABLE_KEY: "pk_test_PUBLICA456" });
    try {
      stripe();
      throw new Error("devia lançar");
    } catch (e) {
      const m = (e as Error).message;
      expect(m.includes("SEGREDO123") || m.includes("PUBLICA456")).toBe(false);
    }
  });
});

describe("reembolso com chaves misturadas", () => {
  test("lança antes do Stripe e não grava nada", async () => {
    env({ STRIPE_SECRET_KEY: "rk_live_x", STRIPE_PUBLISHABLE_KEY: "pk_test_y" });
    let gravou = 0;
    const d = {
      reembolso: {
        findUnique: async () => ({ id: "r1", status: "aprovado", valorCentavos: 1000, stripeRefundId: null, pagamento: { stripePaymentIntentId: "pi_1", consulta: null, pedidoRenovacao: null }, remarcacao: null }),
        update: async () => { gravou++; return {}; },
      },
    };
    await expect(enviarReembolsoStripe("r1", { d: d as never, connect: false })).rejects.toBeInstanceOf(ChavesStripeBloqueadasError);
    expect(gravou).toBe(0);
  });
});

describe("webhook", () => {
  const wh = readFileSync(new URL("./stripe-webhook.ts", import.meta.url), "utf8");
  test("chaves misturadas: 503 antes de reivindicar o evento (nada marcado como feito)", () => {
    expect(/chavesStripeBloqueadas\(\)[\s\S]*?status: 503[\s\S]*?reivindicarEvento\(evento\.id/.test(wh)).toBe(true);
  });
  test("evento de outro modo (livemode × chave): ignorado ANTES de reivindicar e de processar", () => {
    expect(/constructEvent[\s\S]*?eventoDoModoCerto\(evento\.livemode\)[\s\S]*?evento_outro_modo[\s\S]*?reivindicarEvento\(evento\.id/.test(wh)).toBe(true);
  });
  test("não existe mais trava que recusa toda chave live", () => {
    expect(wh.includes("bloqueioChaveLive")).toBe(false);
  });
});
