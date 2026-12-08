/** Modo do Stripe e salvaguardas. Rodar: bun test ./src/lib/stripe-modo.teste.ts */
import { describe, expect, test } from "bun:test";
import { chavePublicaBruta, chavesStripeBloqueadas, classeChavePublica, classeChaveSecreta, conferirChavesStripe, eventoDoModoCerto, modoStripe } from "./stripe-modo";

describe("classes", () => {
  test.each([
    [undefined, "ausente"], ["  ", "ausente"], ["sk_test_a", "teste"], ["rk_test_a", "teste"],
    ["sk_live_a", "live"], ["rk_live_a", "live"], ["pk_live_a", "outra"], ["whsec_a", "outra"],
  ])("secreta %p → %p", (c, esperado) => expect(classeChaveSecreta(c)).toBe(esperado as never));
  test.each([[undefined, "ausente"], ["pk_test_a", "teste"], ["pk_live_a", "live"], ["sk_live_a", "outra"]])(
    "pública %p → %p", (c, esperado) => expect(classeChavePublica(c)).toBe(esperado as never),
  );
  test("nome novo da chave pública tem prioridade; NEXT_PUBLIC_ aceito", () => {
    expect(chavePublicaBruta({ STRIPE_PUBLISHABLE_KEY: "pk_live_a", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_b" })).toBe("pk_live_a");
    expect(chavePublicaBruta({ NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: " pk_test_b " })).toBe("pk_test_b");
  });
});

describe("conferência", () => {
  test("modo vem só da chave secreta", () => {
    expect(modoStripe({ STRIPE_SECRET_KEY: "sk_live_x" })).toBe("live");
    expect(modoStripe({ STRIPE_SECRET_KEY: "sk_test_x" })).toBe("teste");
    expect(modoStripe({})).toBeNull();
  });
  test("teste atual (sem pk, moeda usd) continua sem bloqueio", () => {
    const c = conferirChavesStripe({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_MOEDA: "usd" });
    expect(c.bloqueios).toEqual([]);
    expect(c.modo).toBe("teste");
  });
  test("live coerente: sem bloqueio nem aviso", () => {
    const c = conferirChavesStripe({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PUBLISHABLE_KEY: "pk_live_y", STRIPE_WEBHOOK_SECRET: "whsec_z", STRIPE_MOEDA: "BRL", STRIPE_CONNECT_PAIS: "br" });
    expect([c.bloqueios, c.avisos]).toEqual([[], []]);
  });
  test("mistura de modos bloqueia nos dois sentidos", () => {
    expect(chavesStripeBloqueadas({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PUBLISHABLE_KEY: "pk_test_y" })).toBe(true);
    expect(chavesStripeBloqueadas({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PUBLISHABLE_KEY: "pk_live_y" })).toBe(true);
  });
  test("prefixos desconhecidos bloqueiam", () => {
    expect(conferirChavesStripe({ STRIPE_SECRET_KEY: "pk_live_x" }).bloqueios.map((b) => b.codigo)).toEqual(["chave_secreta_desconhecida"]);
    expect(conferirChavesStripe({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PUBLISHABLE_KEY: "sk_test_y" }).bloqueios.map((b) => b.codigo)).toEqual(["chave_publica_desconhecida"]);
  });
  test("live: moeda ≠ brl bloqueia; país ≠ BR e falta de webhook avisam", () => {
    const c = conferirChavesStripe({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_MOEDA: "usd", STRIPE_CONNECT_PAIS: "US" });
    expect(c.bloqueios.map((b) => b.codigo)).toEqual(["moeda_nao_brl"]);
    expect(c.avisos.map((a) => a.codigo).sort()).toEqual(["pais_nao_br", "webhook_sem_segredo"]);
  });
  test("textos nunca trazem o valor de uma chave", () => {
    const c = conferirChavesStripe({ STRIPE_SECRET_KEY: "sk_live_SEGREDO", STRIPE_PUBLISHABLE_KEY: "pk_test_PUBLICA" });
    const t = JSON.stringify(c);
    expect(t.includes("SEGREDO") || t.includes("PUBLICA")).toBe(false);
  });
  test("segredo do Connect aceita os dois nomes", () => {
    expect(conferirChavesStripe({ STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_a" }).webhookConnectConfigurado).toBe(true);
    expect(conferirChavesStripe({ STRIPE_WEBHOOK_SECRET_CONNECT: "whsec_a" }).webhookConnectConfigurado).toBe(true);
  });
});

describe("evento do modo certo", () => {
  test("live só aceita livemode=true; teste só livemode=false", () => {
    expect(eventoDoModoCerto(true, { STRIPE_SECRET_KEY: "sk_live_x" })).toBe(true);
    expect(eventoDoModoCerto(false, { STRIPE_SECRET_KEY: "sk_live_x" })).toBe(false);
    expect(eventoDoModoCerto(false, { STRIPE_SECRET_KEY: "sk_test_x" })).toBe(true);
    expect(eventoDoModoCerto(true, { STRIPE_SECRET_KEY: "sk_test_x" })).toBe(false);
    expect(eventoDoModoCerto(true, {})).toBe(false);
  });
});
