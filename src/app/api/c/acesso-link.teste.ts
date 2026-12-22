/**
 * Acesso do paciente pelo link (/api/c/*). Banco, cookie e Stripe simulados;
 * nenhuma chamada real a Supabase, Stripe ou Cloudflare.
 * Rodar: bun --conditions=react-server test ./src/app/api/c/acesso-link.teste.ts
 */
import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import crypto from "node:crypto";
import { NextRequest } from "next/server";

process.env.BION_COFRE_CHAVE = Buffer.alloc(32, 7).toString("base64");
process.env.NEXT_PUBLIC_APP_URL = "https://bion.test";
const env = process.env as Record<string, string | undefined>;

let cookie: string | null = null;
mock.module("next/headers", () => ({ cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) }));
const audits: { acao: string; entidadeId?: string }[] = [];
mock.module("@/lib/server/auth", () => ({
  exigirSessao: async () => {
    throw Object.assign(new Error("Não autenticado"), { status: 401 });
  },
  registrarAudit: async (_u: unknown, a: { acao: string }) => void audits.push(a),
}));
mock.module("@/lib/server/rate-limit", () => ({
  limitarAsync: async () => ({ permitido: true, restanteSeg: 0 }),
  obterIp: (r: Request) => r.headers.get("x-real-ip") ?? "desconhecido",
  resposta429: (s: number, erro = "Muitas requisições") => Response.json({ erro }, { status: 429, headers: { "Retry-After": String(s) } }),
}));
let aceiteGeral = true;
mock.module("@/lib/server/aceite-termos", () => ({
  aceiteVigentePendente: async () => !aceiteGeral,
  gravarAceiteAtualizacao: async () => void (aceiteGeral = true),
}));
const salas: string[] = [];
mock.module("@/lib/server/sala-teleconsulta", () => ({
  salaGet: async (_r: unknown, id: string, u: { id: string }, o: { semCanal?: boolean }) => {
    salas.push(`${id}:${u.id}:${o.semCanal}`);
    return Response.json({ ok: true });
  },
  salaPost: async () => Response.json({ ok: true }),
}));
mock.module("@/lib/server/ice-sala", () => ({ iceDaSala: async (id: string) => Response.json({ id }) }));
type Criada = { e: { valorCentavos: number; email: string | null }; voltas: { sucesso: string; cancelado: string } };
const criadas: Criada[] = [];
let sessaoAntiga: { status: string } | null = null;
mock.module("@/lib/server/gateway-pagamento", () => ({
  comissaoPlataformaConnect: () => 0,
  gatewayCheckout: () => ({
    lerSessao: async () => sessaoAntiga,
    expirarSessao: async () => true,
    criarSessaoHospedada: async (e: Criada["e"], voltas: Criada["voltas"]) => {
      criadas.push({ e, voltas });
      return { id: "cs_novo", url: "https://checkout.stripe.test/x" };
    },
  }),
}));
mock.module("@/lib/server/stripe", () => ({ stripeConnectAtivo: () => false, modoCobrancaStripe: () => "plataforma" }));
mock.module("@/lib/server/marca-cobranca-direta", () => ({ contaMedicoDaCobranca: () => null, gravarContaMedicoDaCobranca: async () => {} }));
const pagamento = { id: "pg1", status: "pendente", stripeCheckoutSessionId: null as string | null, stripeContaMedico: null };
mock.module("@/lib/server/pagamentos", () => ({ criarCobranca: async () => pagamento }));

const { hashCpf, cifrarIdentificacao } = await import("@/lib/server/cofre");
const { hashTokenAcesso } = await import("@/lib/server/acesso-consulta");
const L = await import("@/lib/acesso-paciente-link");

/* ---------------- banco em memória (só o que o código usa) ---------------- */
const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const CPF = "52998224725";
const NASC = "1990-05-20";
const TOKEN = "A".repeat(43);
const TOKEN_B = "B".repeat(43);
type Linha = Record<string, unknown>;
let consultas: Linha[] = [];
let acessos: Linha[] = [];
let tentativas: Linha[] = [];
let sessoes: Linha[] = [];
let consentimentos: Linha[] = [];
let documentos: Linha[] = [];
let auditoria: Linha[] = [];

const num = (v: unknown) => (v instanceof Date ? v.getTime() : (v as number));
function casa(linha: Linha, where: Linha): boolean {
  return Object.entries(where).every(([k, c]) => {
    if (k === "OR") return (c as Linha[]).some((w) => casa(linha, w));
    const v = linha[k] ?? null;
    if (c && typeof c === "object" && !(c instanceof Date)) {
      return Object.entries(c as Linha).every(([op, alvo]) => {
        if (op === "gt") return v !== null && num(v) > num(alvo);
        if (op === "gte") return v !== null && num(v) >= num(alvo);
        if (op === "in") return (alvo as unknown[]).includes(v);
        if (op === "notIn") return !(alvo as unknown[]).includes(v);
        if (op === "contains") return typeof v === "string" && v.includes(alvo as string);
        throw new Error("operador não simulado: " + op);
      });
    }
    return v === c;
  });
}
const tabela = (ler: () => Linha[], ligar: (l: Linha) => Linha = (l) => l) => ({
  findUnique: async ({ where }: { where: Linha }) => {
    const l = ler().find((x) => casa(x, where));
    return l ? ligar(l) : null;
  },
  findFirst: async ({ where }: { where: Linha }) => {
    const l = ler().filter((x) => casa(x, where)).at(-1);
    return l ? ligar(l) : null;
  },
  findMany: async ({ where }: { where: Linha }) => ler().filter((x) => casa(x, where)).map(ligar),
  count: async ({ where }: { where: Linha }) => ler().filter((x) => casa(x, where)).length,
  create: async ({ data }: { data: Linha }) => {
    const l = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
    ler().push(l);
    return l;
  },
  update: async ({ where, data }: { where: Linha; data: Linha }) => Object.assign(ler().find((x) => casa(x, where)) ?? {}, data),
  updateMany: async ({ where, data }: { where: Linha; data: Linha }) => {
    const ls = ler().filter((x) => casa(x, where));
    ls.forEach((l) => Object.assign(l, data));
    return { count: ls.length };
  },
});
const consultaCompleta = (id: unknown) => {
  const c = consultas.find((x) => x.id === id);
  return c ? { ...c, acessoConsulta: acessos.find((a) => a.consultaId === id) ?? null } : null;
};
const fakeDb: Linha = {
  acessoConsulta: tabela(() => acessos, (a) => ({ ...a, consulta: consultaCompleta(a.consultaId) })),
  tentativaAcessoPaciente: tabela(() => tentativas),
  sessaoPacienteCpf: tabela(() => sessoes, (s) => ({ ...s, consulta: consultaCompleta(s.consultaId) })),
  consentimento: tabela(() => consentimentos),
  auditLog: tabela(() => auditoria),
  documento: tabela(() => documentos),
  pagamento: { update: async ({ data }: { data: Linha }) => Object.assign(pagamento, data) },
  $executeRaw: async () => 0,
};
fakeDb.$transaction = async (fn: (tx: unknown) => unknown) => fn(fakeDb);
(globalThis as unknown as { prisma: unknown }).prisma = fakeDb;

const validar = await import("./[token]/validar/route");
const estado = await import("./[token]/route");
const aceite = await import("./[token]/aceite/route");
const checkout = await import("./[token]/checkout/route");
const sala = await import("./[token]/sala/route");
const ice = await import("./[token]/ice/route");
const docs = await import("./[token]/documentos/route");
const doc = await import("./[token]/documentos/[documentoId]/route");
const sair = await import("./[token]/sair/route");
const { TEXTO_ACEITE_TERMOS: _t, aceiteTermosPayload } = await import("@/lib/aceite-termos");
void _t;

const ctx = (token = TOKEN) => ({ params: Promise.resolve({ token }) });
const ctxDoc = (documentoId: string, token = TOKEN) => ({ params: Promise.resolve({ token, documentoId }) });
const req = (metodo = "GET", corpo?: unknown, ip = "10.0.0.1") =>
  new NextRequest("https://bion.test/api/c/x", {
    method: metodo,
    headers: { "x-real-ip": ip, "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
const tentar = (p: { token?: string; cpf?: string; nasc?: string; ip?: string; robo?: string } = {}) =>
  validar.POST(req("POST", { cpf: p.cpf ?? CPF, dataNascimento: p.nasc ?? NASC, turnstileToken: p.robo ?? "" }, p.ip), ctx(p.token));

function semear() {
  const paciente = {
    nomeCompleto: "Maria Teste",
    cpfHash: hashCpf(CPF),
    cpfCifrado: cifrarIdentificacao("paciente-sem-conta", { cpf: CPF } as Parameters<typeof cifrarIdentificacao>[1]),
    dataNascimento: new Date(NASC + "T00:00:00Z"),
  };
  const consulta = (id: string) => ({
    id,
    pacienteId: "tec1",
    pacienteSemContaId: "psc1",
    medicoId: "med1",
    especialidade: "Clínica",
    dataInicio: new Date(Date.now() + 10 * MIN),
    status: "em_espera",
    pago: false,
    valor: 150,
    tipoAtendimento: "consulta",
    createdAt: new Date(),
    captadorId: "cap1",
    medico: { nome: "Dra. Ana", perfilMedico: { crm: "123", stripeAccountId: null } },
    pagamento: null,
    pacienteSemConta: paciente,
  });
  const acesso = (consultaId: string, token: string) => ({
    id: "ac-" + consultaId,
    consultaId,
    tokenHash: hashTokenAcesso(token),
    expiraEm: new Date(Date.now() + 10 * DIA),
    revogadoEm: null,
    bloqueadoAte: null,
    tentativasFalhas: 0,
  });
  consultas = [consulta("c1"), consulta("c2")];
  acessos = [acesso("c1", TOKEN), acesso("c2", TOKEN_B)];
}

const fetchOriginal = globalThis.fetch;
afterAll(() => {
  globalThis.fetch = fetchOriginal;
});
beforeEach(() => {
  env.NODE_ENV = "test";
  delete env.TURNSTILE_SECRET_KEY;
  delete env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  env.BION_PAGAMENTO_STRIPE = "true";
  env.STRIPE_SECRET_KEY = "sk_test_falsa";
  env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_test_falsa";
  globalThis.fetch = (async () => {
    throw new Error("rede proibida no teste");
  }) as unknown as typeof fetch;
  cookie = null;
  aceiteGeral = true;
  tentativas = [];
  sessoes = [];
  documentos = [];
  consentimentos = [];
  auditoria = [];
  audits.length = salas.length = criadas.length = 0;
  sessaoAntiga = null;
  Object.assign(pagamento, { status: "pendente", stripeCheckoutSessionId: null });
  semear();
});

async function entrar(token = TOKEN) {
  const r = await tentar({ token });
  expect(r.status).toBe(200);
  cookie = /bion_paciente_consulta=([^;]+)/.exec(r.headers.get("set-cookie") ?? "")![1];
  return r;
}
const aceitar = (id = "c1") => consentimentos.push({ id: "k" + id, quem: "tec1", aceito: true, finalidade: L.finalidadeTeleconsultaLink(id) });
const conferirHeaders = (r: Response) => {
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(r.headers.get("referrer-policy")).toBe("no-referrer");
  expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
};

describe("validação neutra", () => {
  test("link inexistente, vencido, revogado, CPF errado e data errada dão a MESMA resposta", async () => {
    const casos: (() => Promise<Response>)[] = [
      () => tentar({ token: "Z".repeat(43) }),
      () => tentar({ token: "fora-do-formato" }),
      () => ((acessos[0].expiraEm = new Date(Date.now() - 1)), tentar()),
      () => ((acessos[0].revogadoEm = new Date()), tentar()),
      () => tentar({ cpf: "11144477735" }),
      () => tentar({ nasc: "1990-05-21" }),
    ];
    const respostas: string[] = [];
    for (const caso of casos) {
      semear();
      tentativas = [];
      const r = await caso();
      conferirHeaders(r);
      expect(r.headers.get("set-cookie")).toBeNull();
      respostas.push(r.status + JSON.stringify([...r.headers].sort()) + (await r.text()));
    }
    expect(new Set(respostas).size).toBe(1);
    expect(respostas[0]).toContain(L.ERRO_ACESSO_NEUTRO);
    expect(respostas[0].startsWith("401")).toBe(true);
  });

  test("compara CPF e data com timingSafeEqual, inclusive quando o link não existe", async () => {
    const espia = spyOn(crypto, "timingSafeEqual");
    await tentar({ token: "Z".repeat(43) });
    const semLink = espia.mock.calls.length;
    espia.mockClear();
    await tentar({ cpf: "11144477735" });
    expect(semLink).toBe(2);
    expect(espia.mock.calls.length).toBe(2);
    espia.mockRestore();
  });

  test("a auditoria guarda o motivo, nunca o CPF nem o IP em claro", async () => {
    await tentar({ nasc: "1990-05-21" });
    await tentar();
    expect(tentativas.map((t) => t.motivo)).toEqual(["nascimento_divergente", "ok"]);
    expect(tentativas.every((t) => t.rota === "link_consulta")).toBe(true);
    const tudo = JSON.stringify([tentativas, sessoes]);
    expect(tudo).not.toContain(CPF);
    expect(tudo).not.toContain("10.0.0.1");
  });

  test("dado mal formatado é 400 e não conta como erro", async () => {
    expect((await tentar({ cpf: "123" })).status).toBe(400);
    expect((await tentar({ nasc: "2020-02-31" })).status).toBe(400);
    expect(tentativas.length).toBe(0);
  });
});

describe("trava de 5 erros", () => {
  test("a 5ª falha já responde 429 e bloqueia por 30 min, mesmo com os dados certos", async () => {
    for (let i = 0; i < 4; i++) expect((await tentar({ nasc: "1980-01-01", ip: "10.0.0." + i })).status).toBe(401);
    const quinta = await tentar({ nasc: "1980-01-01", ip: "10.0.0.9" });
    expect(quinta.status).toBe(429);
    conferirHeaders(quinta);
    expect(Number(quinta.headers.get("retry-after"))).toBeGreaterThan(29 * 60);
    expect(tentativas.at(-1)?.bloqueadoAte).toBeInstanceOf(Date);
    const certa = await tentar({ ip: "10.0.0.50" });
    expect(certa.status).toBe(429);
    expect(certa.headers.get("set-cookie")).toBeNull();
    expect(sessoes.length).toBe(0);
  });

  test("bloqueio do CPF vale em outro link e vence depois de 30 min", async () => {
    for (let i = 0; i < 5; i++) await tentar({ token: "Z".repeat(43), ip: "10.0.1." + i });
    expect((await tentar({ token: TOKEN_B })).status).toBe(429);
    for (const t of tentativas) {
      t.criadoEm = new Date((t.criadoEm as Date).getTime() - 31 * MIN);
      if (t.bloqueadoAte) t.bloqueadoAte = new Date((t.bloqueadoAte as Date).getTime() - 31 * MIN);
    }
    expect((await tentar({ token: TOKEN_B })).status).toBe(200);
  });

  test("5 CPFs diferentes no mesmo link travam o link; a sessão já aberta continua", async () => {
    await entrar();
    for (let i = 0; i < 5; i++) await tentar({ cpf: ("1234567890" + i).padStart(11, "0"), ip: "10.0.2." + i });
    expect((await tentar()).status).toBe(429);
    expect((await estado.GET(req(), ctx())).status).toBe(200);
  });

  test("um CPF bloqueado não bloqueia outras pessoas da mesma rede", async () => {
    for (let i = 0; i < 5; i++) await tentar({ token: "Z".repeat(43), cpf: "11144477735" });
    expect((await tentar()).status).toBe(200);
  });

  test("acertar zera a contagem", async () => {
    for (let i = 0; i < 4; i++) await tentar({ nasc: "1980-01-01" });
    expect((await tentar()).status).toBe(200);
    // O relógio do teste pode cair no mesmo ms do acerto: separa os erros antigos.
    for (const t of tentativas.filter((x) => !x.sucesso)) t.criadoEm = new Date(Date.now() - MIN);
    expect((await tentar({ nasc: "1980-01-01" })).status).toBe(401);
  });
});

describe("Turnstile", () => {
  const ligar = () => {
    env.TURNSTILE_SECRET_KEY = "segredo-falso";
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-falso";
  };
  const responder = (corpo: unknown, status = 200) => {
    const chamadas: { url: string; corpo: string }[] = [];
    globalThis.fetch = (async (url: string, o: RequestInit) => {
      chamadas.push({ url: String(url), corpo: String(o.body) });
      return Response.json(corpo, { status });
    }) as unknown as typeof fetch;
    return chamadas;
  };
  test("produção sem uma das chaves: 503 e ninguém entra", async () => {
    env.NODE_ENV = "production";
    for (const chave of [null, "TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"]) {
      delete env.TURNSTILE_SECRET_KEY;
      delete env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      if (chave) env[chave] = "x";
      const r = await tentar({ robo: "t" });
      expect(r.status).toBe(503);
      expect((await r.json()).codigo).toBe("turnstile_nao_configurado");
      conferirHeaders(r);
    }
    expect(sessoes.length).toBe(0);
  });
  test("aprovado: confere no siteverify e entra; cookie Secure em produção", async () => {
    env.NODE_ENV = "production";
    ligar();
    const chamadas = responder({ success: true });
    const r = await tentar({ robo: "token-bom" });
    expect(r.status).toBe(200);
    expect(chamadas[0].url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(chamadas[0].corpo).toContain("response=token-bom");
    expect(r.headers.get("set-cookie")).toContain("Secure");
  });
  test("recusado ou ausente: 403, auditado, sem contar para a trava", async () => {
    ligar();
    responder({ success: false });
    for (let i = 0; i < 6; i++) expect((await tentar({ robo: i ? "ruim" : "" })).status).toBe(403);
    responder({ success: true });
    expect((await tentar({ robo: "bom" })).status).toBe(200);
  });
  test("Cloudflare fora do ar: 503 (nunca libera sem conferir)", async () => {
    ligar();
    expect((await tentar({ robo: "t" })).status).toBe(503);
    responder({}, 502);
    expect((await tentar({ robo: "t" })).status).toBe(503);
    expect(sessoes.length).toBe(0);
  });
});

describe("sessão", () => {
  test("cookie httpOnly/Lax/Path=/ e só o SHA-256 no banco", async () => {
    const r = await entrar();
    const sc = r.headers.get("set-cookie")!;
    expect(sc).toContain("HttpOnly");
    expect(sc.toLowerCase()).toContain("samesite=lax");
    expect(sc).toContain("Path=/");
    expect(sessoes[0].tokenHash).toBe(crypto.createHash("sha256").update(cookie!).digest("hex"));
    expect(JSON.stringify(sessoes)).not.toContain(cookie!);
    expect(sessoes[0]).toMatchObject({ escopo: "consulta", consultaId: "c1", pacienteSemContaId: "psc1" });
  });
  test("sem cookie, vencida ou de outra consulta: 401 em todas as rotas", async () => {
    const todas = async (token = TOKEN) => [
      await estado.GET(req(), ctx(token)),
      await aceite.POST(req("POST", {}), ctx(token)),
      await checkout.POST(req("POST", {}), ctx(token)),
      await sala.GET(req(), ctx(token)),
      await sala.POST(req("POST", {}), ctx(token)),
      await ice.GET(req(), ctx(token)),
      await docs.GET(req(), ctx(token)),
      await doc.GET(req(), ctxDoc("d1", token)),
    ];
    const negadas = (rs: Response[]) => rs.forEach((r) => (expect(r.status).toBe(401), conferirHeaders(r)));
    negadas(await todas());
    await entrar();
    negadas(await todas(TOKEN_B)); // mesma pessoa, outra consulta
    sessoes[0].expiraEm = new Date(Date.now() - 1);
    negadas(await todas());
  });
  test("sair revoga no banco: o cookie antigo não volta a funcionar", async () => {
    await entrar();
    expect((await estado.GET(req(), ctx())).status).toBe(200);
    const r = await sair.POST(req("POST"), ctx());
    expect(r.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(sessoes[0].revogadaEm).toBeInstanceOf(Date);
    expect((await estado.GET(req(), ctx())).status).toBe(401);
  });
  test("revogar ou reemitir o link derruba a sessão", async () => {
    await entrar();
    acessos[0].revogadoEm = new Date();
    expect((await estado.GET(req(), ctx())).status).toBe(401);
    acessos[0].revogadoEm = null;
    acessos[0].tokenHash = hashTokenAcesso("N".repeat(43));
    expect((await estado.GET(req(), ctx())).status).toBe(401);
  });
  test("dura 4 h; perto da consulta vai até a sala fechar", () => {
    const agora = new Date("2026-12-22T12:00:00Z");
    const em = (h: number) => L.expiracaoSessaoPaciente(new Date(agora.getTime() + h * 60 * MIN), agora).getTime() - agora.getTime();
    expect(em(48)).toBe(4 * 60 * MIN);
    expect(em(3)).toBe(5 * 60 * MIN);
  });
  test("o resumo não expõe CPF nem identificadores internos", async () => {
    await entrar();
    const txt = await (await estado.GET(req(), ctx())).text();
    for (const segredo of [CPF, "tec1", "psc1", NASC, "Teste"]) expect(txt).not.toContain(segredo);
  });
});

describe("aceite, pagamento e sala", () => {
  test("sem aceite não paga nem entra na sala; aceite grava os termos e a teleconsulta", async () => {
    aceiteGeral = false;
    await entrar();
    expect((await checkout.POST(req("POST"), ctx())).status).toBe(403);
    expect((await sala.GET(req(), ctx())).status).toBe(403);
    expect((await aceite.POST(req("POST", { aceito: true }), ctx())).status).toBe(400);
    const corpo = { ...aceiteTermosPayload("PACIENTE"), versaoTeleconsulta: L.VERSAO_TELECONSULTA_LINK };
    expect((await aceite.POST(req("POST", corpo), ctx())).status).toBe(200);
    expect(consentimentos[0]).toMatchObject({ aceito: true, finalidade: L.finalidadeTeleconsultaLink("c1") });
    expect((await checkout.POST(req("POST"), ctx())).status).toBe(200);
  });
  test("aceite: texto exato do Jurídico, versão v1, data/hora e IP na auditoria", async () => {
    expect(L.TEXTO_ACEITE_TELECONSULTA).toBe(
      "Concordo em ser atendido(a) por vídeo (teleconsulta), ciente das limitações do atendimento remoto (sem exame físico presencial e não indicado para urgências), autorizo a transmissão de áudio, imagem e dados de saúde para este atendimento e li os Termos de Uso e a Política de Privacidade.",
    );
    await entrar();
    const corpo = { ...aceiteTermosPayload("PACIENTE"), versaoTeleconsulta: "teleconsulta-link-v0-2026-12-22" };
    expect((await aceite.POST(req("POST", corpo), ctx())).status).toBe(400); // texto antigo
    corpo.versaoTeleconsulta = "teleconsulta-link-v1-2026-12-22";
    expect((await aceite.POST(req("POST", corpo, "203.0.113.9"), ctx())).status).toBe(200);
    expect(consentimentos.length).toBe(1);
    expect(auditoria.length).toBe(1);
    expect(auditoria[0]).toMatchObject({ acao: "CONSENTIMENTO_TELECONSULTA_LINK", entidadeId: "c1" });
    expect(auditoria[0].detalhes).toMatch(/teleconsulta-link-v1-2026-12-22 .* em \d{4}-\d\d-\d\dT.*Z IP 203\.0\.113\.9$/);
  });
  test("prazo do captador: 2 h, ou 15 min antes da consulta; vencido não abre cobrança", async () => {
    await entrar();
    aceitar();
    const lido = async () => new Date((await (await estado.GET(req(), ctx())).json()).consulta.reservaExpiraEm).getTime();
    const agora = Date.now();
    const criar = (criadaHa: number, faltam: number) =>
      Object.assign(consultas[0], { createdAt: new Date(agora - criadaHa * MIN), dataInicio: new Date(agora + faltam * MIN) });
    criar(0, 24 * 60);
    expect(await lido()).toBe(agora + 120 * MIN);
    criar(0, 60);
    expect(await lido()).toBe(agora + 45 * MIN);
    criar(100, 24 * 60); // com a regra antiga já teria vencido
    expect((await checkout.POST(req("POST"), ctx())).status).toBe(200);
    criar(121, 24 * 60);
    const r = await checkout.POST(req("POST"), ctx());
    expect(r.status).toBe(409);
    expect((await r.json()).codigo).toBe("prazo_encerrado");
    expect(criadas.length).toBe(1);
  });
  test("checkout usa o valor do banco, sem e-mail técnico, e volta para o link", async () => {
    await entrar();
    aceitar();
    const r = await checkout.POST(req("POST", { valor: 1 }), ctx());
    expect(await r.json()).toEqual({ url: "https://checkout.stripe.test/x" });
    expect(criadas[0].e).toMatchObject({ valorCentavos: 15000, email: null });
    expect(criadas[0].voltas).toEqual({
      sucesso: `https://bion.test/c/${TOKEN}?pagamento=sucesso`,
      cancelado: `https://bion.test/c/${TOKEN}?pagamento=cancelado`,
    });
    expect(pagamento.stripeCheckoutSessionId).toBe("cs_novo");
    expect(consultas[0].pago).toBe(false); // só o webhook confirma
  });
  test("pagamento em processamento não abre outra cobrança", async () => {
    await entrar();
    aceitar();
    pagamento.stripeCheckoutSessionId = "cs_velho";
    sessaoAntiga = { status: "complete" };
    expect((await checkout.POST(req("POST"), ctx())).status).toBe(409);
    sessaoAntiga = null; // ilegível: falha fechada
    expect((await checkout.POST(req("POST"), ctx())).status).toBe(503);
    expect(criadas.length).toBe(0);
  });
  test("sala e ICE só com pago === true e sempre na consulta da sessão", async () => {
    await entrar();
    aceitar();
    expect((await sala.GET(req(), ctx())).status).toBe(402);
    expect((await ice.GET(req(), ctx())).status).toBe(402);
    consultas[0].pago = true;
    expect((await sala.GET(req(), ctx())).status).toBe(200);
    expect(salas).toEqual(["c1:tec1:true"]);
    expect(await (await ice.GET(req(), ctx())).json()).toEqual({ id: "c1" });
  });
});

describe("documentos", () => {
  const novo = (id: string, p: Linha = {}) => ({
    id,
    tipo: "receita",
    titulo: "Receita " + id,
    status: "emitido",
    consultaId: "c1",
    pacienteId: "tec1",
    medicoId: "med1",
    conteudo: "{}",
    createdAt: new Date(),
    medico: { nome: "Dra. Ana", perfilMedico: { crm: "123" } },
    paciente: { nome: "Maria Teste", perfilPaciente: null },
    ...p,
  });
  beforeEach(() => {
    documentos = [
      novo("ok"),
      novo("atestado", { tipo: "atestado" }),
      novo("outra-consulta", { consultaId: "c2" }),
      novo("outro-paciente", { pacienteId: "tec2" }),
      novo("antigo", { createdAt: new Date(Date.now() - (L.JANELA_DOCUMENTOS_RECENTES_DIAS + 1) * DIA) }),
      novo("exame", { tipo: "exame" }),
    ];
  });
  test("lista só receita/atestado desta consulta e recentes", async () => {
    await entrar();
    const { documentos: lista } = await (await docs.GET(req(), ctx())).json();
    expect(lista.map((d: { id: string }) => d.id).sort()).toEqual(["atestado", "ok"]);
  });
  test("baixar documento de fora é 404 igual ao inexistente", async () => {
    await entrar();
    const corpos = new Set<string>();
    for (const id of ["outra-consulta", "outro-paciente", "antigo", "exame", "nao-existe"]) {
      const r = await doc.GET(req(), ctxDoc(id));
      expect(r.status).toBe(404);
      corpos.add(await r.text());
    }
    expect(corpos.size).toBe(1);
    expect(audits.length).toBe(0);
  });
  test("baixar documento permitido identifica o paciente e fica auditado", async () => {
    await entrar();
    const r = await doc.GET(req(), ctxDoc("ok"));
    expect(r.status).toBe(200);
    conferirHeaders(r);
    expect((await r.json()).documento).toMatchObject({ paciente: "Maria Teste", pacienteCpf: CPF, pacienteNascimento: NASC });
    expect(audits).toContainEqual(expect.objectContaining({ acao: "DOCUMENTO_BAIXADO_LINK", entidadeId: "ok" }));
  });
});
