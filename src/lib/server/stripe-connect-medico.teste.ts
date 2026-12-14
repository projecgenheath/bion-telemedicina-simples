/**
 * Onboarding Stripe Connect do médico (helper + rotas), com Stripe e banco falsos.
 * Rodar: bun --conditions=react-server test ./src/lib/server/stripe-connect-medico.teste.ts
 */
import { expect, mock, test } from "bun:test";

type Perfil = { id: string; userId: string; stripeAccountId: string | null; stripeChargesEnabled: boolean; stripePayoutsEnabled: boolean; stripeDetailsSubmitted: boolean; stripeContaAtualizadaEm: Date | null };
const perfis: Perfil[] = [];
const novo = (userId: string): Perfil => ({ id: `pf-${userId}`, userId, stripeAccountId: null, stripeChargesEnabled: false, stripePayoutsEnabled: false, stripeDetailsSubmitted: false, stripeContaAtualizadaEm: null });
let falharGravacao = 0;
/** Se definido, o próximo accounts.create lança StripeIdempotencyError; "achar" grava a conta na lista antes. */
let falhaIdempotencia: { medicoId: string; modo: "achar" | "vazio" } | null = null;
const casa = (p: Perfil, w: Record<string, unknown>): boolean =>
  Object.entries(w).every(([k, v]) => (k === "OR" ? (v as Record<string, unknown>[]).some((o) => casa(p, o)) : (p as Record<string, unknown>)[k] === v));
(globalThis as unknown as { prisma: unknown }).prisma = {
  perfilMedico: {
    findUnique: async ({ where }: { where: { userId: string } }) => perfis.find((p) => p.userId === where.userId) ?? null,
    findFirst: async ({ where }: { where: Record<string, unknown> }) => perfis.find((p) => casa(p, where)) ?? null,
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Perfil> }) => {
      if (falharGravacao > 0) {
        falharGravacao--;
        throw new Error("falha de teste no banco");
      }
      const alvo = perfis.filter((p) => casa(p, where));
      alvo.forEach((p) => Object.assign(p, data));
      return { count: alvo.length };
    },
  },
};

let sessao: { id: string; email: string; role: string } | null = { id: "m1", email: "m1@t.local", role: "MEDICO" };
mock.module("@/lib/server/auth", () => ({
  exigirPapel: async (...papeis: string[]) => {
    if (!sessao) throw Object.assign(new Error("Não autenticado"), { status: 401 });
    if (!papeis.includes(sessao.role)) throw Object.assign(new Error("Acesso negado"), { status: 403 });
    return sessao;
  },
}));

const criadas: { params: Record<string, unknown>; chave?: string; id?: string }[] = [];
type ContaFake = { charges_enabled: boolean; payouts_enabled: boolean; details_submitted: boolean; requirements?: { disabled_reason: string | null; currently_due: string[] }; metadata?: Record<string, string> };
const contasStripe: Record<string, ContaFake> = {};
let retrieves = 0;
/** Quando true, o fake accounts.list responde por páginas (Promise) em vez de async iterator. */
let listarPorPagina = false;
const paginasPedidas: (string | null)[] = [];
const links: Record<string, unknown>[] = [];
const fake = {
  accounts: {
    create: async (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) => {
      if (falhaIdempotencia) {
        const { medicoId, modo } = falhaIdempotencia;
        falhaIdempotencia = null;
        if (modo === "achar") {
          const id = `acct_idem_${medicoId}`;
          contasStripe[id] = {
            charges_enabled: false,
            payouts_enabled: false,
            details_submitted: false,
            metadata: { perfilMedicoId: `pf-${medicoId}`, medicoId, plataforma: "bion" },
          };
        }
        throw Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters"), {
          name: "StripeIdempotencyError",
          type: "idempotency_error",
          rawType: "idempotency_error",
        });
      }
      const ja = criadas.find((c) => c.chave && opts?.idempotencyKey && c.chave === opts.idempotencyKey);
      if (ja?.id) return { id: ja.id, ...contasStripe[ja.id] };
      const id = `acct_${criadas.length + 1}`;
      criadas.push({ params, chave: opts?.idempotencyKey, id });
      contasStripe[id] = { charges_enabled: false, payouts_enabled: false, details_submitted: false, metadata: (params.metadata as Record<string, string> | undefined) ?? {} };
      return { id, ...contasStripe[id] };
    },
    // Como o stripe-node: accounts.list depende de `this` (lá, this._makeRequest).
    // Chamado solto (sem bind) lança o mesmo TypeError visto em produção.
    _contas: contasStripe,
    list(this: { _contas?: typeof contasStripe } | undefined, params?: { limit?: number; starting_after?: string }) {
      if (!this || !this._contas) throw new TypeError("Cannot read properties of undefined (reading '_makeRequest')");
      const todas = Object.entries(this._contas).map(([id, c]) => ({ id, ...c }));
      if (listarPorPagina) {
        paginasPedidas.push(params?.starting_after ?? null);
        // Resposta paginada (Promise), 1 conta por página: exercita o laço de paginação.
        const inicio = params?.starting_after ? todas.findIndex((a) => a.id === params.starting_after) + 1 : 0;
        const data = todas.slice(inicio, inicio + 1);
        return Promise.resolve({ data, has_more: inicio + data.length < todas.length });
      }
      return (async function* () {
        for (const a of todas) yield a;
      })();
    },
    retrieve: async (id: string) => {
      retrieves++;
      return { id, ...contasStripe[id] };
    },
  },
  accountLinks: {
    create: async (p: Record<string, unknown>) => {
      links.push(p);
      return { url: `https://connect.stripe.test/${String(p.account)}`, expires_at: 1_900_000_000 };
    },
  },
};
process.env.STRIPE_SECRET_KEY = "sk_test_fake";
mock.module("@/lib/server/stripe", () => ({
  stripe: () => fake,
  tipoContaConnect: () => (process.env.STRIPE_CONNECT_TIPO_CONTA === "express" ? "express" : "standard"),
  stripeConnectAtivo: () => true,
}));

const h = await import("./stripe-connect-medico");
const cob = await import("@/lib/medico-cobravel");

test("parâmetros: standard sem capabilities; express pede card_payments + transfers; país BR", () => {
  const s = h.parametrosNovaConta("standard", { id: "m", email: "a@b", perfilMedicoId: "pf-m" });
  expect(s.type).toBe("standard");
  expect(s.country).toBe("BR");
  expect(s.capabilities).toBeUndefined();
  expect(s.metadata).toEqual({ perfilMedicoId: "pf-m", medicoId: "m", plataforma: "bion" });
  const e = h.parametrosNovaConta("express", { id: "m", perfilMedicoId: "pf-m" });
  expect(e.capabilities).toEqual({ card_payments: { requested: true }, transfers: { requested: true } });
});

test("garantirContaMedico é idempotente: nunca cria segunda conta", async () => {
  perfis.push(novo("m1"));
  const a = await h.garantirContaMedico({ id: "m1", email: "m1@t.local" });
  expect(a.criada).toBe(true);
  expect(a.status.conta).toBe("acct_1");
  expect(criadas[0].chave).toBe("bion-connect-medico-pf-m1-standard-BR");
  expect(h.chaveIdempotenciaConta("pf-m1")).toBe("bion-connect-medico-pf-m1-standard-BR");
  expect(criadas[0].params.metadata).toEqual({ perfilMedicoId: "pf-m1", medicoId: "m1", plataforma: "bion" });
  const b = await h.garantirContaMedico({ id: "m1" });
  expect(b.criada).toBe(false);
  expect(criadas.length).toBe(1);
});

test("sync grava status e medicoPodeSerCobrado usa o status gravado (charges E payouts)", async () => {
  expect(await cob.medicoPodeSerCobrado("direta", "acct_1")).toBe(false);
  contasStripe.acct_1 = { charges_enabled: true, payouts_enabled: false, details_submitted: true };
  const s1 = await h.sincronizarContaMedico("m1");
  expect(s1.pronta).toBe(false);
  expect(await cob.medicoPodeSerCobrado("direta", "acct_1")).toBe(false);
  contasStripe.acct_1.payouts_enabled = true;
  await h.gravarStatusConta({ id: "acct_1", ...contasStripe.acct_1 } as never);
  expect(await cob.medicoPodeSerCobrado("direta", "acct_1")).toBe(true);
  expect(await cob.medicoPodeSerCobrado("direta", "acct_desconhecida")).toBe(false);
  expect(await h.gravarStatusConta({ id: "acct_x", charges_enabled: true } as never)).toBe(false);
});

test("rotas: GET status, POST cria (idempotente), link, retorno; só médico", async () => {
  perfis.push(novo("m2"));
  sessao = { id: "m2", email: "m2@t.local", role: "MEDICO" };
  const conta = await import("@/app/api/medico/stripe/conta/route");
  const g = await (await conta.GET()).json();
  expect(g.temConta).toBe(false);
  expect(JSON.stringify(g)).not.toContain("acct_");
  const p1 = await (await conta.POST()).json();
  const p2 = await (await conta.POST()).json();
  expect(p1.criada).toBe(true);
  expect(p2.criada).toBe(false);
  expect(criadas.length).toBe(2);

  const { NextRequest } = await import("next/server");
  const link = await import("@/app/api/medico/stripe/conta/link/route");
  const l = await (await link.POST(new NextRequest("https://app.test/api/medico/stripe/conta/link", { method: "POST" }))).json();
  expect(l.url).toBe("https://connect.stripe.test/acct_2");
  expect(links.at(-1)?.return_url).toBe("https://app.test/api/medico/stripe/conta/retorno");

  const ret = await import("@/app/api/medico/stripe/conta/retorno/route");
  contasStripe.acct_2 = { charges_enabled: true, payouts_enabled: true, details_submitted: true };
  const r = await ret.GET(new NextRequest("https://app.test/api/medico/stripe/conta/retorno"));
  expect(r.headers.get("location")).toBe("https://app.test/painel?painel=perfil&stripe=ok");
  expect(perfis.find((x) => x.userId === "m2")?.stripeChargesEnabled).toBe(true);
  const rf = await ret.GET(new NextRequest("https://app.test/api/medico/stripe/conta/retorno?refresh=1"));
  expect(rf.headers.get("location")).toBe("https://connect.stripe.test/acct_2");

  sessao = { id: "p1", email: "p@t", role: "PACIENTE" };
  expect((await conta.GET()).status).toBe(403);
  expect((await conta.POST()).status).toBe(403);
  sessao = null;
  const semLogin = await ret.GET(new NextRequest("https://app.test/api/medico/stripe/conta/retorno"));
  expect(semLogin.headers.get("location")).toBe("https://app.test/entrar");
});

test("chaves misturadas (sk_live + pk_test): helper e rotas recusam com 503 + código; nada é criado", async () => {
  const antes = criadas.length;
  perfis.push(novo("m3"));
  process.env.STRIPE_PUBLISHABLE_KEY = "pk_test_fake";
  try {
    await expect(h.garantirContaMedico({ id: "m3" }, { chave: "sk_live_x" })).rejects.toMatchObject({ status: 503, codigo: h.CODIGO_CHAVES_STRIPE });
    await expect(h.garantirContaMedico({ id: "m3" }, { chave: "rk_live_x" })).rejects.toMatchObject({ status: 503, codigo: h.CODIGO_CHAVES_STRIPE });
    await expect(h.linkOnboardingMedico({ id: "m1" }, "https://app.test", { chave: "sk_live_x" })).rejects.toMatchObject({ codigo: h.CODIGO_CHAVES_STRIPE });
    sessao = { id: "m3", email: "m3@t.local", role: "MEDICO" };
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    const conta = await import("@/app/api/medico/stripe/conta/route");
    const r = await conta.POST();
    expect(r.status).toBe(503);
    expect((await r.json()).codigo).toBe("stripe_chaves_inconsistentes");
    const { NextRequest } = await import("next/server");
    const link = await import("@/app/api/medico/stripe/conta/link/route");
    const l = await link.POST(new NextRequest("https://app.test/x", { method: "POST" }));
    expect(l.status).toBe(503);
    const ret = await import("@/app/api/medico/stripe/conta/retorno/route");
    perfis.find((p) => p.userId === "m3")!.stripeAccountId = "acct_m3";
    const rr = await ret.GET(new NextRequest("https://app.test/api/medico/stripe/conta/retorno?refresh=1"));
    expect(rr.headers.get("location")).toBe("https://app.test/painel?painel=perfil&stripe=indisponivel");
  } finally {
    process.env.STRIPE_SECRET_KEY = "sk_test_fake";
    delete process.env.STRIPE_PUBLISHABLE_KEY;
  }
  expect(criadas.length).toBe(antes);
});

test("chave live coerente: o onboarding funciona (a trava antiga saiu)", async () => {
  perfis.push(novo("lv7"));
  process.env.STRIPE_PUBLISHABLE_KEY = "pk_live_fake";
  try {
    const r = await h.linkOnboardingMedico({ id: "lv7", email: "lv7@t.local" }, "https://bion.test", { chave: "sk_live_x" });
    expect(r?.url).toMatch(/^https:\/\/connect\.stripe\.test\/acct_/);
    expect(links.at(-1)?.return_url).toBe("https://bion.test/api/medico/stripe/conta/retorno");
    expect(links.at(-1)?.refresh_url).toBe("https://bion.test/api/medico/stripe/conta/retorno?refresh=1");
  } finally {
    delete process.env.STRIPE_PUBLISHABLE_KEY;
  }
});

test("live exige https nas URLs do onboarding", async () => {
  expect(h.baseOnboardingValida("http://bion.test", { STRIPE_SECRET_KEY: "sk_live_x" })).toBe(false);
  expect(h.baseOnboardingValida("https://bion.test", { STRIPE_SECRET_KEY: "sk_live_x" })).toBe(true);
  expect(h.baseOnboardingValida("http://localhost:3000", { STRIPE_SECRET_KEY: "sk_test_x" })).toBe(true);
  const antes = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_live_x";
  try {
    await expect(h.linkOnboardingMedico({ id: "lv7" }, "http://bion.test")).rejects.toMatchObject({ status: 503 });
  } finally {
    process.env.STRIPE_SECRET_KEY = antes;
  }
});

test("conta gravada de outro modo (teste → live): desvincula e cria a do modo atual", async () => {
  const p = novo("lv8");
  p.stripeAccountId = "acct_de_teste";
  p.stripeChargesEnabled = true;
  perfis.push(p);
  const original = fake.accounts.retrieve;
  fake.accounts.retrieve = async (id: string) => {
    if (id === "acct_de_teste") {
      throw Object.assign(new Error("No such account: 'acct_de_teste'; a similar object exists in test mode, but a live mode key was used to make this request."), { code: "resource_missing", statusCode: 404 });
    }
    return original(id);
  };
  try {
    const r = await h.garantirContaMedico({ id: "lv8" });
    expect(r.criada).toBe(true);
    expect(p.stripeAccountId).not.toBe("acct_de_teste");
    expect(p.stripeAccountId).toMatch(/^acct_\d+$/);
  } finally {
    fake.accounts.retrieve = original;
  }
});

test("retorno com conta de outro modo: desvincula e volta 'pendente' sem erro", async () => {
  const p = novo("lv9");
  p.stripeAccountId = "acct_sumiu";
  perfis.push(p);
  const original = fake.accounts.retrieve;
  fake.accounts.retrieve = async () => { throw Object.assign(new Error("No such account"), { code: "resource_missing" }); };
  try {
    const s = await h.sincronizarContaMedico("lv9");
    expect(s.conta).toBeNull();
    expect(p.stripeAccountId).toBeNull();
  } finally {
    fake.accounts.retrieve = original;
  }
});

test("perfil da plataforma incompleto vira mensagem clara, não erro interno", async () => {
  const r = h.respostaErroConnect(
    Object.assign(
      new Error(
        "You must complete your platform profile to use Connect and create live connected accounts. Visit your dashboard at https://dashboard.stripe.com/connect/accounts/overview to answer the questionnaire.",
      ),
      { type: "StripeInvalidRequestError", statusCode: 400 },
    ),
  );
  expect(r?.status).toBe(503);
  const j = (await r!.json()) as { erro: string; codigo: string };
  expect(j.codigo).toBe("stripe_plataforma_incompleta");
  expect(j.erro).toContain("documento");
  expect(h.ehPerfilPlataformaIncompleto(Object.assign(new Error("Invalid email"), { statusCode: 400 }))).toBe(false);
});

test("conta de teste na chave live (400, sem code): desvincula e abre o cadastro do modo atual", async () => {
  const p = novo("lv12");
  p.stripeAccountId = "acct_teste_live";
  p.stripeChargesEnabled = true;
  perfis.push(p);
  const original = fake.accounts.retrieve;
  fake.accounts.retrieve = async (id: string) => {
    if (id === "acct_teste_live") {
      throw Object.assign(
        new Error("The account acct_teste_live was a test account created with a testmode key, and therefore can only be used with testmode keys."),
        { type: "StripeInvalidRequestError", rawType: "api_error", statusCode: 400 },
      );
    }
    return original(id);
  };
  try {
    expect(
      h.ehContaInexistenteNoModo(
        Object.assign(new Error("The account acct_x was a test account created with a testmode key, and therefore can only be used with testmode keys."), {
          statusCode: 400,
          rawType: "api_error",
        }),
      ),
    ).toBe(true);
    expect(h.ehContaInexistenteNoModo(Object.assign(new Error("Invalid email"), { statusCode: 400 }))).toBe(false);
    const r = await h.linkOnboardingMedico({ id: "lv12", email: "lv12@t.local" }, "https://bion.test");
    expect(r?.url).toMatch(/^https:\/\/connect\.stripe\.test\/acct_/);
    expect(p.stripeAccountId).not.toBe("acct_teste_live");
    expect(p.stripeChargesEnabled).toBe(false);
    expect(links.at(-1)?.account).toBe(p.stripeAccountId);
  } finally {
    fake.accounts.retrieve = original;
  }
});

test("erro qualquer no retrieve (rede): NÃO desvincula a conta", async () => {
  const p = novo("lv10");
  p.stripeAccountId = "acct_ok";
  perfis.push(p);
  const original = fake.accounts.retrieve;
  fake.accounts.retrieve = async () => { throw Object.assign(new Error("timeout"), { type: "StripeConnectionError" }); };
  try {
    await expect(h.garantirContaMedico({ id: "lv10" })).rejects.toThrow("timeout");
    expect(p.stripeAccountId).toBe("acct_ok");
  } finally {
    fake.accounts.retrieve = original;
  }
});

test("account.application.deauthorized: perfil fica não cobrável, id mantido", async () => {
  const p = novo("lv11");
  Object.assign(p, { stripeAccountId: "acct_desc", stripeChargesEnabled: true, stripePayoutsEnabled: true });
  perfis.push(p);
  expect(await h.marcarContaDesconectada("acct_desc")).toBe(true);
  expect([p.stripeAccountId, p.stripeChargesEnabled, p.stripePayoutsEnabled]).toEqual(["acct_desc", false, false]);
  expect(await h.marcarContaDesconectada("acct_ninguem")).toBe(false);
});

test("refresh=1 sem conta NÃO cria conta; volta com stripe=sem_conta", async () => {
  perfis.push(novo("m4"));
  sessao = { id: "m4", email: "m4@t.local", role: "MEDICO" };
  const antes = criadas.length;
  const { NextRequest } = await import("next/server");
  const ret = await import("@/app/api/medico/stripe/conta/retorno/route");
  const r = await ret.GET(new NextRequest("https://app.test/api/medico/stripe/conta/retorno?refresh=1"));
  expect(r.headers.get("location")).toBe("https://app.test/painel?painel=perfil&stripe=sem_conta");
  expect(criadas.length).toBe(antes);
});

test("guarda do updateMany: stripeAccountId \"\" conta como vazio", async () => {
  const p = novo("m5");
  p.stripeAccountId = "";
  perfis.push(p);
  const r = await h.garantirContaMedico({ id: "m5" });
  expect(r.criada).toBe(true);
  expect(p.stripeAccountId).toMatch(/^acct_/);
});

test("requirements gravados e expostos (disabled_reason, currently_due)", async () => {
  contasStripe.acct_1 = { charges_enabled: false, payouts_enabled: false, details_submitted: true, requirements: { disabled_reason: "requirements.past_due", currently_due: ["individual.id_number", "external_account"] } };
  const s = await h.sincronizarContaMedico("m1");
  expect(s.motivoBloqueio).toBe("requirements.past_due");
  expect(s.pendencias).toBe(2);
  sessao = { id: "m1", email: "m1@t.local", role: "MEDICO" };
  const conta = await import("@/app/api/medico/stripe/conta/route");
  const g = await (await conta.GET()).json();
  expect(g.pendencias).toBe(2);
  expect(g.motivoBloqueio).toBe("requirements.past_due");
});

test("webhook account.updated fora de ordem: relê a conta no Stripe (estado atual), não grava o payload", async () => {
  contasStripe.acct_1 = { charges_enabled: true, payouts_enabled: true, details_submitted: true, requirements: { disabled_reason: null, currently_due: [] } };
  const antes = retrieves;
  // evento ANTIGO chega por último dizendo charges=false: o estado gravado é o atual (true)
  expect(await h.sincronizarContaDoEvento("acct_1")).toBe(true);
  expect(retrieves).toBe(antes + 1);
  expect(await cob.medicoPodeSerCobrado("direta", "acct_1")).toBe(true);
  // conta de ninguém: não lê nem grava
  expect(await h.sincronizarContaDoEvento("acct_estranha")).toBe(false);
  expect(retrieves).toBe(antes + 1);
});

test("ChavesStripeBloqueadasError lançada dentro do stripe() vira 503 stripe_chaves_inconsistentes", async () => {
  perfis.push(novo("m6"));
  sessao = { id: "m6", email: "m6@t.local", role: "MEDICO" };
  const original = fake.accounts.create;
  fake.accounts.create = async () => {
    throw Object.assign(new Error("Chaves do Stripe recusadas"), { name: "ChavesStripeBloqueadasError", codigo: "chaves_stripe_bloqueadas" });
  };
  try {
    const conta = await import("@/app/api/medico/stripe/conta/route");
    const r = await conta.POST();
    expect(r.status).toBe(503);
    expect((await r.json()).codigo).toBe("stripe_chaves_inconsistentes");
    const { NextRequest } = await import("next/server");
    const link = await import("@/app/api/medico/stripe/conta/link/route");
    expect((await link.POST(new NextRequest("https://app.test/x", { method: "POST" }))).status).toBe(503);
  } finally {
    fake.accounts.create = original;
  }
});

test("STRIPE_CONNECT_PAIS: padrão BR, US quando definido, inválido volta para BR", () => {
  const antes = process.env.STRIPE_CONNECT_PAIS;
  try {
    delete process.env.STRIPE_CONNECT_PAIS;
    expect(h.paisContaConnect()).toBe("BR");
    expect(h.parametrosNovaConta("standard", { id: "m", perfilMedicoId: "pf-m" }).country).toBe("BR");
    process.env.STRIPE_CONNECT_PAIS = " us ";
    expect(h.paisContaConnect()).toBe("US");
    expect(h.parametrosNovaConta("express", { id: "m", perfilMedicoId: "pf-m" }).country).toBe("US");
    for (const ruim of ["USA", "1A", "", "b"]) expect(h.paisContaConnect(ruim)).toBe("BR");
  } finally {
    if (antes === undefined) delete process.env.STRIPE_CONNECT_PAIS;
    else process.env.STRIPE_CONNECT_PAIS = antes;
  }
});

test("falha no banco depois do create: o retry reaproveita a conta (não cria segunda)", async () => {
  const p = novo("m7");
  perfis.push(p);
  falharGravacao = 1;
  const antes = criadas.length;
  await expect(h.garantirContaMedico({ id: "m7", email: "m7@t.local" })).rejects.toThrow("falha de teste no banco");
  expect(criadas.length).toBe(antes + 1);
  expect(p.stripeAccountId).toBeNull();
  const r = await h.garantirContaMedico({ id: "m7", email: "m7@t.local" });
  expect(criadas.length).toBe(antes + 1);
  expect(r.criada).toBe(false);
  expect(r.status.conta).toBe(criadas[antes]?.id);
  expect(p.stripeAccountId).toBe(criadas[antes]?.id);
});

test("conta já existente no Stripe (metadata do médico) é reaproveitada, sem create", async () => {
  const p = novo("m8");
  perfis.push(p);
  contasStripe.acct_ja = {
    charges_enabled: false,
    payouts_enabled: false,
    details_submitted: false,
    metadata: { perfilMedicoId: "pf-m8", medicoId: "m8", plataforma: "bion" },
  };
  const antes = criadas.length;
  const r = await h.garantirContaMedico({ id: "m8" });
  expect(criadas.length).toBe(antes);
  expect(r.criada).toBe(false);
  expect(r.status.conta).toBe("acct_ja");
  expect(p.stripeAccountId).toBe("acct_ja");
});

test("idempotency key inclui perfil, tipo e país, e não o e-mail", () => {
  expect(h.chaveIdempotenciaConta("pf-abc")).toBe("bion-connect-medico-pf-abc-standard-BR");
  expect(h.chaveIdempotenciaConta("pf-abc", "express", "US")).toBe("bion-connect-medico-pf-abc-express-US");
  expect(h.chaveIdempotenciaConta("pf-abc")).toBe(h.chaveIdempotenciaConta("pf-abc"));
});

test("StripeIdempotencyError: se a conta existir na metadata, reaproveita e grava", async () => {
  const p = novo("m9");
  perfis.push(p);
  falhaIdempotencia = { medicoId: "m9", modo: "achar" };
  const antes = criadas.length;
  const r = await h.garantirContaMedico({ id: "m9", email: "m9@t.local" });
  expect(criadas.length).toBe(antes);
  expect(r.criada).toBe(false);
  expect(r.status.conta).toBe("acct_idem_m9");
  expect(p.stripeAccountId).toBe("acct_idem_m9");
});

test("StripeIdempotencyError sem conta na metadata: 409 stripe_tente_novamente", async () => {
  const p = novo("m10");
  perfis.push(p);
  falhaIdempotencia = { medicoId: "m10", modo: "vazio" };
  const antes = criadas.length;
  await expect(h.garantirContaMedico({ id: "m10", email: "m10@t.local" })).rejects.toMatchObject({
    status: 409,
    codigo: "stripe_tente_novamente",
  });
  expect(criadas.length).toBe(antes);
  expect(p.stripeAccountId).toBeNull();

  sessao = { id: "m10", email: "m10@t.local", role: "MEDICO" };
  falhaIdempotencia = { medicoId: "m10", modo: "vazio" };
  const conta = await import("@/app/api/medico/stripe/conta/route");
  const res = await conta.POST();
  expect(res.status).toBe(409);
  const body = await res.json();
  expect(body.codigo).toBe("stripe_tente_novamente");
  expect(String(body.erro).toLowerCase()).toContain("alguns minutos");
});

test("accounts.list do stripe-node depende de this: busca por metadata funciona (auto-paginação) sem _makeRequest undefined", async () => {
  contasStripe.acct_m10 = {
    charges_enabled: true,
    payouts_enabled: true,
    details_submitted: true,
    metadata: { perfilMedicoId: "pf-m10", medicoId: "m10", plataforma: "bion" },
  };
  const achada = await h.buscarContaPorMetadata(fake as never, { perfilMedicoId: "pf-m10", medicoId: "m10" });
  expect(achada?.id).toBe("acct_m10");
});

test("accounts.list depende de this: paginação por páginas (Promise) acha a conta na 2ª página", async () => {
  for (const k of Object.keys(contasStripe)) delete contasStripe[k];
  contasStripe.acct_outra = { charges_enabled: false, payouts_enabled: false, details_submitted: false, metadata: {} };
  contasStripe.acct_m11 = {
    charges_enabled: false,
    payouts_enabled: false,
    details_submitted: false,
    metadata: { perfilMedicoId: "pf-m11", medicoId: "m11", plataforma: "bion" },
  };
  listarPorPagina = true;
  try {
    paginasPedidas.length = 0;
    const achada = await h.buscarContaPorMetadata(fake as never, { perfilMedicoId: "pf-m11", medicoId: "m11" });
    expect(achada?.id).toBe("acct_m11");
    expect(paginasPedidas).toEqual([null, "acct_outra"]);
  } finally {
    listarPorPagina = false;
  }
});
