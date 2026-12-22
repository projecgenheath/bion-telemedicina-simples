/**
 * Portal do paciente por CPF + data de nascimento (/api/paciente-cpf/*).
 * Banco, cookie e Stripe simulados; nenhuma chamada real.
 * Rodar: bun --conditions=react-server test ./src/app/api/paciente-cpf/portal-cpf.teste.ts
 */
import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import crypto from "node:crypto";
import { NextRequest } from "next/server";

process.env.BION_COFRE_CHAVE = Buffer.alloc(32, 7).toString("base64");
process.env.NEXT_PUBLIC_APP_URL = "https://bion.test";
const env = process.env as Record<string, string | undefined>;

let cookie: string | null = null;
const COOKIE = "bion_paciente_portal";
mock.module("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === COOKIE && cookie ? { value: cookie } : undefined) }),
}));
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
    salas.push(`get:${id}:${u.id}:${o.semCanal}`);
    return Response.json({ ok: true });
  },
  salaPost: async (_r: unknown, id: string, u: { id: string }) => {
    salas.push(`post:${id}:${u.id}`);
    return Response.json({ ok: true });
  },
}));
mock.module("@/lib/server/ice-sala", () => ({
  iceDaSala: async (id: string, u: { id: string }) => {
    salas.push(`ice:${id}:${u.id}`);
    return Response.json({ ok: true });
  },
}));
type Criada = { e: { valorCentavos: number; email: string | null }; voltas: { sucesso: string; cancelado: string } };
const criadas: Criada[] = [];
mock.module("@/lib/server/gateway-pagamento", () => ({
  comissaoPlataformaConnect: () => 0,
  gatewayCheckout: () => ({
    lerSessao: async () => null,
    expirarSessao: async () => true,
    criarSessaoHospedada: async (e: Criada["e"], voltas: Criada["voltas"]) => {
      criadas.push({ e, voltas });
      return { id: "cs_novo", url: "https://checkout.stripe.test/x" };
    },
  }),
}));
mock.module("@/lib/server/stripe", () => ({ stripeConnectAtivo: () => false, modoCobrancaStripe: () => "plataforma" }));
mock.module("@/lib/server/marca-cobranca-direta", () => ({ contaMedicoDaCobranca: () => null, gravarContaMedicoDaCobranca: async () => {} }));
mock.module("@/lib/server/pagamentos", () => ({
  criarCobranca: async () => ({ id: "pg1", status: "pendente", stripeCheckoutSessionId: null, stripeContaMedico: null }),
}));

const { hashCpf, cifrarIdentificacao } = await import("@/lib/server/cofre");
const { hashTokenAcesso } = await import("@/lib/server/acesso-consulta");
const L = await import("@/lib/acesso-paciente-link");
const { aceiteTermosPayload } = await import("@/lib/aceite-termos");

/* ---------------- banco em memória (só o que o código usa) ---------------- */
const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const A = { cpf: "52998224725", nasc: "1990-05-20" }; // sem conta, agendada por captador
const B = { cpf: "11144477735", nasc: "1985-01-02" }; // conta do app
type Linha = Record<string, unknown>;
let semConta: Linha[] = [];
let usuarios: Linha[] = [];
let consultas: Linha[] = [];
let tentativas: Linha[] = [];
let sessoes: Linha[] = [];
let consentimentos: Linha[] = [];
let documentos: Linha[] = [];
let logs: Linha[] = [];

const num = (v: unknown) => (v instanceof Date ? v.getTime() : (v as number));
const OPS = ["gt", "gte", "lt", "in", "notIn", "contains", "is"];
function casa(l: Linha | null | undefined, where: Linha): boolean {
  if (!l) return false;
  return Object.entries(where).every(([k, c]) => {
    if (k === "OR") return (c as Linha[]).some((w) => casa(l, w));
    const v = l[k];
    if (!c || typeof c !== "object" || c instanceof Date) return v === c;
    const ops = Object.keys(c);
    if (!ops.some((o) => OPS.includes(o))) return casa(v as Linha, c as Linha); // relação
    return Object.entries(c).every(([op, alvo]) => {
      if (op === "is") return casa(v as Linha, alvo as Linha);
      if (op === "gt") return v != null && num(v) > num(alvo);
      if (op === "gte") return v != null && num(v) >= num(alvo);
      if (op === "lt") return v != null && num(v) < num(alvo);
      if (op === "in") return (alvo as unknown[]).includes(v);
      if (op === "notIn") return !(alvo as unknown[]).includes(v);
      if (op === "contains") return typeof v === "string" && v.includes(alvo as string);
      throw new Error("operador não simulado: " + op);
    });
  });
}
const tabela = (ler: () => Linha[], ligar: (l: Linha) => Linha = (l) => l) => {
  const achar = (where: Linha) => ler().map((l) => [l, ligar(l)] as const).filter(([, x]) => casa(x, where));
  return {
    findUnique: async ({ where }: { where: Linha }) => achar(where)[0]?.[1] ?? null,
    findFirst: async ({ where }: { where: Linha }) => achar(where).at(-1)?.[1] ?? null,
    findMany: async ({ where }: { where: Linha }) => achar(where).map(([, x]) => x),
    count: async ({ where }: { where: Linha }) => achar(where).length,
    create: async ({ data }: { data: Linha }) => {
      const l = { id: crypto.randomUUID(), createdAt: new Date(), revogadaEm: null, ...data };
      ler().push(l);
      return l;
    },
    updateMany: async ({ where, data }: { where: Linha; data: Linha }) => {
      const ls = achar(where);
      ls.forEach(([l]) => Object.assign(l, data));
      return { count: ls.length };
    },
  };
};
const fakeDb: Linha = {
  pacienteSemConta: tabela(() => semConta),
  user: tabela(() => usuarios),
  perfilPaciente: tabela(() => usuarios.filter((u) => u.perfilPaciente).map((u) => ({ ...(u.perfilPaciente as Linha), userId: u.id, user: u }))),
  consulta: tabela(() => consultas),
  tentativaAcessoPaciente: tabela(() => tentativas),
  sessaoPacienteCpf: tabela(() => sessoes, (s) => ({ ...s, pacienteSemConta: semConta.find((p) => p.id === s.pacienteSemContaId) ?? null })),
  consentimento: tabela(() => consentimentos),
  documento: tabela(() => documentos, (d) => ({ ...d, consulta: consultas.find((c) => c.id === d.consultaId) ?? null })),
  auditLog: tabela(() => logs),
  pagamento: { update: async () => ({}) },
  $executeRaw: async () => 0,
};
fakeDb.$transaction = async (fn: (tx: unknown) => unknown) => fn(fakeDb);
(globalThis as unknown as { prisma: unknown }).prisma = fakeDb;

const entrarRota = await import("./entrar/route");
const me = await import("./me/route");
const sair = await import("./sair/route");
const aceite = await import("./consultas/[consultaId]/aceite/route");
const checkout = await import("./consultas/[consultaId]/checkout/route");
const sala = await import("./consultas/[consultaId]/sala/route");
const ice = await import("./consultas/[consultaId]/ice/route");
const doc = await import("./documentos/[documentoId]/route");

const vazio = { params: Promise.resolve({}) };
const ctx = (consultaId: string) => ({ params: Promise.resolve({ consultaId }) });
const ctxDoc = (documentoId: string) => ({ params: Promise.resolve({ documentoId }) });
const req = (metodo = "GET", corpo?: unknown, ip = "10.0.0.1") =>
  new NextRequest("https://bion.test/api/paciente-cpf/x", {
    method: metodo,
    headers: { "x-real-ip": ip, "content-type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
const tentar = (p: { cpf?: string; nasc?: string; ip?: string; robo?: string } = {}) =>
  entrarRota.POST(req("POST", { cpf: p.cpf ?? A.cpf, dataNascimento: p.nasc ?? A.nasc, turnstileToken: p.robo ?? "" }, p.ip), vazio);
async function entrar(quem = A) {
  const r = await tentar(quem);
  expect(r.status).toBe(200);
  cookie = decodeURIComponent(new RegExp(COOKIE + "=([^;]+)").exec(r.headers.get("set-cookie") ?? "")![1]);
  return r;
}
const conferirHeaders = (r: Response) => {
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(r.headers.get("referrer-policy")).toBe("no-referrer");
  expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
};
const aceitar = (id: string, quem: string) =>
  consentimentos.push({ id: "k" + id, quem, aceito: true, finalidade: L.finalidadeTeleconsultaLink(id) });
const consulta = (id: string, p: Linha) => ({
  id,
  pacienteId: "tecA",
  pacienteSemContaId: null,
  captadorId: null,
  medicoId: "med1",
  especialidade: "Clínica",
  dataInicio: new Date(Date.now() + 20 * MIN),
  status: "em_espera",
  pago: false,
  valor: 150,
  cobranca: null,
  tipoAtendimento: "padrao",
  createdAt: new Date(),
  motivoConsulta: "queixa sigilosa",
  medico: { nome: "Dra. Ana", perfilMedico: { crm: "123", stripeAccountId: null } },
  pagamento: null,
  ...p,
});
const documento = (id: string, p: Linha) => ({
  id,
  tipo: "receita",
  titulo: "Doc " + id,
  status: "emitido",
  consultaId: "cA",
  pacienteId: "tecA",
  medicoId: "med1",
  conteudo: "conteudo sigiloso",
  createdAt: new Date(),
  medico: { nome: "Dra. Ana", perfilMedico: { crm: "123" } },
  paciente: { nome: "Bruno Teste", perfilPaciente: { cpf: "111.444.777-35", dataNascimento: new Date(B.nasc + "T00:00:00Z") } },
  ...p,
});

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
  consentimentos = [];
  logs = [];
  audits.length = salas.length = criadas.length = 0;
  semConta = [
    {
      id: "pscA",
      nomeCompleto: "Maria Teste",
      cpfHash: hashCpf(A.cpf),
      cpfUltimos4: "4725",
      cpfCifrado: cifrarIdentificacao("paciente-sem-conta", { cpf: A.cpf } as Parameters<typeof cifrarIdentificacao>[1]),
      dataNascimento: new Date(A.nasc + "T00:00:00Z"),
    },
  ];
  usuarios = [
    {
      id: "contaB",
      nome: "Bruno Teste",
      role: "PACIENTE",
      status: "ativo",
      perfilPaciente: { cpf: "111.444.777-35", dataNascimento: new Date(B.nasc + "T00:00:00Z") },
    },
  ];
  consultas = [
    consulta("cA", { pacienteSemContaId: "pscA" }),
    consulta("cB", { pacienteId: "contaB" }),
    consulta("cA-velha", { pacienteSemContaId: "pscA", dataInicio: new Date(Date.now() - 91 * DIA), status: "concluida" }),
  ];
  documentos = [
    documento("dA", {}),
    documento("dA-atestado", { tipo: "atestado" }),
    documento("dA-antigo", { createdAt: new Date(Date.now() - (L.JANELA_DOCUMENTOS_RECENTES_DIAS + 1) * DIA) }),
    documento("dA-exame", { tipo: "exame_solicitado" }),
    documento("dB", { pacienteId: "contaB", consultaId: null }),
  ];
});

describe("entrar", () => {
  test("cria sessão de portal, cookie httpOnly e só o hash no banco", async () => {
    env.NODE_ENV = "production";
    env.TURNSTILE_SECRET_KEY = "s";
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "k";
    globalThis.fetch = (async () => Response.json({ success: true })) as unknown as typeof fetch;
    const r = await entrar({ ...A, robo: "t" } as typeof A);
    conferirHeaders(r);
    const sc = r.headers.get("set-cookie") ?? "";
    for (const p of ["HttpOnly", "Secure"]) expect(sc).toContain(p);
    expect(sc.toLowerCase()).toContain("samesite=lax");
    expect(sessoes.length).toBe(1);
    expect(sessoes[0]).toMatchObject({ escopo: "portal", consultaId: null, pacienteSemContaId: "pscA", tokenHash: hashTokenAcesso(cookie!) });
    const horas = (num(sessoes[0].expiraEm) - Date.now()) / 3_600_000;
    expect(horas).toBeGreaterThan(3.9);
    expect(horas).toBeLessThan(5);
    const gravado = JSON.stringify([sessoes, tentativas]);
    for (const segredo of [cookie!, A.cpf, A.nasc, "10.0.0.1"]) expect(gravado).not.toContain(segredo);
    expect(tentativas[0]).toMatchObject({ rota: "portal_cpf", sucesso: true });
  });

  test("CPF inexistente e data errada têm exatamente a mesma resposta", async () => {
    const respostas = await Promise.all([
      tentar({ cpf: "39053344705", ip: "1.1.1.1" }),
      tentar({ nasc: "1990-05-21", ip: "1.1.1.2" }),
      tentar({ cpf: B.cpf, nasc: A.nasc, ip: "1.1.1.3" }),
    ]);
    const vistos = await Promise.all(
      respostas.map(async (r) => JSON.stringify([r.status, await r.text(), [...r.headers].sort()])),
    );
    expect(respostas[0].status).toBe(401);
    expect(new Set(vistos).size).toBe(1);
    respostas.forEach(conferirHeaders);
    expect(tentativas.map((t) => t.motivo)).toEqual(["cpf_inexistente", "nascimento_divergente", "nascimento_divergente"]);
    expect(sessoes.length).toBe(0);
  });

  test("5 erros travam por 30 min, com ou sem cadastro, mesmo trocando de IP e com o dado certo depois", async () => {
    for (const alvo of [{ cpf: A.cpf, nasc: "2000-01-01" }, { cpf: "39053344705", nasc: "2000-01-01" }]) {
      const status: number[] = [];
      for (let i = 0; i < 5; i++) status.push((await tentar({ ...alvo, ip: `2.2.2.${i}` })).status);
      expect(status).toEqual([401, 401, 401, 401, 429]);
    }
    const r = await tentar({ ip: "9.9.9.9" });
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(29 * 60);
    conferirHeaders(r);
    expect(sessoes.length).toBe(0);
  });

  test("erros no link e no portal somam na mesma trava do CPF", async () => {
    for (let i = 0; i < 4; i++) {
      tentativas.push({ rota: "link_consulta", cpfHash: hashCpf(A.cpf), ipHash: "x", sucesso: false, motivo: "cpf_divergente", bloqueadoAte: null, criadoEm: new Date() });
    }
    expect((await tentar({ nasc: "2000-01-01" })).status).toBe(429);
  });

  test("limite por IP: 20 erros em CPFs diferentes", async () => {
    let ultimo = 0;
    for (let i = 0; i < 20; i++) ultimo = (await tentar({ cpf: String(10000000000 + i), ip: "3.3.3.3" })).status;
    expect(ultimo).toBe(429);
    expect((await tentar({ ip: "3.3.3.3" })).status).toBe(429);
    expect((await tentar({ ip: "3.3.3.4" })).status).toBe(200);
  });

  test("Turnstile fail-closed: sem chaves 503, fora do ar 503, recusado 403; nada disso conta na trava", async () => {
    env.NODE_ENV = "production";
    expect((await tentar()).status).toBe(503);
    env.TURNSTILE_SECRET_KEY = "s";
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "k";
    expect((await tentar({ robo: "t" })).status).toBe(503); // rede falhou
    expect((await tentar()).status).toBe(403); // sem token
    globalThis.fetch = (async () => Response.json({ success: false })) as unknown as typeof fetch;
    for (let i = 0; i < 6; i++) expect((await tentar({ robo: "t" })).status).toBe(403);
    expect(sessoes.length).toBe(0);
    expect(new Set(tentativas.map((t) => `${t.rota}:${t.motivo}`))).toEqual(new Set(["portal_cpf:turnstile_invalido"]));
    globalThis.fetch = (async () => Response.json({ success: true })) as unknown as typeof fetch;
    expect((await tentar({ robo: "t" })).status).toBe(200);
  });

  test("GET informa se já entrou, sem dado da pessoa", async () => {
    const ler = async () => (await entrarRota.GET(req(), vazio)).json();
    expect(await ler()).toEqual({ autenticado: false, chaveTurnstile: null, indisponivel: false });
    await entrar();
    expect(await ler()).toEqual({ autenticado: true, chaveTurnstile: null, indisponivel: false });
  });
});

describe("sessão", () => {
  test("sair revoga no banco e apaga o cookie; o token antigo não volta a valer", async () => {
    await entrar();
    expect((await me.GET(req(), vazio)).status).toBe(200);
    const r = await sair.POST(req("POST"), vazio);
    expect(sessoes[0].revogadaEm).toBeInstanceOf(Date);
    expect(r.headers.get("set-cookie")).toContain("Max-Age=0");
    const depois = await me.GET(req(), vazio);
    expect(depois.status).toBe(401);
    conferirHeaders(depois);
  });
  test("sessão vencida, de link (escopo consulta) ou sem cookie: 401", async () => {
    expect((await me.GET(req(), vazio)).status).toBe(401);
    await entrar();
    sessoes[0].escopo = "consulta";
    expect((await me.GET(req(), vazio)).status).toBe(401);
    Object.assign(sessoes[0], { escopo: "portal", expiraEm: new Date(Date.now() - 1) });
    expect((await me.GET(req(), vazio)).status).toBe(401);
  });
  test("trocar o id da conta dentro do cookie invalida a sessão", async () => {
    await entrar(B);
    expect(cookie).toEndWith(".contaB");
    cookie = cookie!.replace("contaB", "contaX");
    expect((await me.GET(req(), vazio)).status).toBe(401);
    await entrar(A);
    cookie += ".contaB";
    expect((await me.GET(req(), vazio)).status).toBe(401);
  });
  test("conta suspensa ou anonimizada perde o acesso na hora", async () => {
    await entrar(B);
    usuarios[0].status = "suspenso";
    expect((await me.GET(req(), vazio)).status).toBe(401);
    Object.assign(usuarios[0], { status: "ativo", perfilPaciente: { cpf: "", dataNascimento: null } });
    expect((await me.GET(req(), vazio)).status).toBe(401);
  });
  test("agendamento de terceiro com outra data não abre a conta antiga do mesmo CPF", async () => {
    semConta.push({ ...semConta[0], id: "pscB", cpfHash: hashCpf(B.cpf), dataNascimento: new Date("2001-01-01T00:00:00Z") });
    await entrar({ cpf: B.cpf, nasc: "2001-01-01" });
    expect(cookie).not.toContain("contaB");
    const j = await (await me.GET(req(), vazio)).json();
    expect(j.consultas).toEqual([]);
    expect(j.documentos).toEqual([]);
  });
});

describe("me", () => {
  test("só as próprias consultas e documentos recentes, sem CPF em claro nem dado clínico", async () => {
    await entrar();
    const r = await me.GET(req(), vazio);
    conferirHeaders(r);
    const texto = await r.text();
    const j = JSON.parse(texto);
    expect(j.paciente).toEqual({ nome: "Maria Teste", cpf: "***.***.*47-25" });
    expect(j.consultas.map((c: { consulta: { id: string } }) => c.consulta.id)).toEqual(["cA"]);
    expect(j.consultas[0]).toMatchObject({ podePagar: true, podeEntrar: false, aceitePendente: true });
    expect(j.documentos.map((d: { id: string }) => d.id).sort()).toEqual(["dA", "dA-atestado"]);
    for (const x of [A.cpf, "529.982", A.nasc, "sigilos"]) expect(texto).not.toContain(x);
  });
  test("conta antiga do app vê as consultas e os documentos dela", async () => {
    await entrar(B);
    Object.assign(consultas[1], { pago: true, status: "confirmada" });
    aceitar("cB", "contaB");
    const j = await (await me.GET(req(), vazio)).json();
    expect(j.paciente).toEqual({ nome: "Bruno Teste", cpf: "***.***.*77-35" });
    expect(j.consultas.map((c: { consulta: { id: string } }) => c.consulta.id)).toEqual(["cB"]);
    expect(j.consultas[0]).toMatchObject({ podePagar: false, podeEntrar: true, aceitePendente: false });
    expect(j.documentos.map((d: { id: string }) => d.id)).toEqual(["dB"]);
  });
});

describe("isolamento entre pacientes", () => {
  test("consulta de outro CPF: 404 em aceite, checkout, sala e ICE", async () => {
    consultas.forEach((c) => (c.pago = true));
    aceitar("cA", "tecA");
    aceitar("cB", "contaB");
    for (const [quem, alheia] of [[A, "cB"], [B, "cA"]] as const) {
      await entrar(quem);
      const rs = [
        await aceite.POST(req("POST", {}), ctx(alheia)),
        await checkout.POST(req("POST"), ctx(alheia)),
        await sala.GET(req(), ctx(alheia)),
        await sala.POST(req("POST", {}), ctx(alheia)),
        await ice.GET(req(), ctx(alheia)),
      ];
      expect(rs.map((r) => r.status)).toEqual([404, 404, 404, 404, 404]);
      rs.forEach(conferirHeaders);
    }
    expect(salas).toEqual([]);
    expect(criadas).toEqual([]);
  });
  test("documento de outro CPF, com mais de 90 dias ou de outro tipo: 404 igual a inexistente, sem auditoria", async () => {
    await entrar();
    const corpos = new Set<string>();
    for (const id of ["dB", "dA-antigo", "dA-exame", "nao-existe"]) {
      const r = await doc.GET(req(), ctxDoc(id));
      expect(r.status).toBe(404);
      corpos.add(await r.text());
    }
    expect(corpos.size).toBe(1);
    await entrar(B);
    expect((await doc.GET(req(), ctxDoc("dA"))).status).toBe(404);
    expect(audits).toEqual([]);
  });
  test("sem sessão, nada abre", async () => {
    const rs = [await sala.GET(req(), ctx("cA")), await ice.GET(req(), ctx("cA")), await checkout.POST(req("POST"), ctx("cA")), await doc.GET(req(), ctxDoc("dA"))];
    expect(rs.map((r) => r.status)).toEqual([401, 401, 401, 401]);
  });
});

describe("fluxo da própria consulta", () => {
  test("documento próprio sai identificado e auditado", async () => {
    await entrar();
    const r = await doc.GET(req(), ctxDoc("dA"));
    expect(r.status).toBe(200);
    conferirHeaders(r);
    expect((await r.json()).documento).toMatchObject({ paciente: "Maria Teste", pacienteCpf: A.cpf, pacienteNascimento: A.nasc });
    expect(audits).toContainEqual(expect.objectContaining({ acao: "DOCUMENTO_BAIXADO_PORTAL_CPF", entidadeId: "dA" }));
    await entrar(B);
    expect((await (await doc.GET(req(), ctxDoc("dB"))).json()).documento.paciente).toBe("Bruno Teste");
  });
  test("aceite: exige a versão do Jurídico e grava versão, data/hora e IP", async () => {
    await entrar();
    expect((await checkout.POST(req("POST"), ctx("cA"))).status).toBe(403);
    const corpo = aceiteTermosPayload("PACIENTE");
    expect((await aceite.POST(req("POST", { ...corpo, versaoTeleconsulta: "outra" }), ctx("cA"))).status).toBe(400);
    expect((await aceite.POST(req("POST", { ...corpo, versaoTeleconsulta: L.VERSAO_TELECONSULTA_LINK }), ctx("cA"))).status).toBe(200);
    expect(L.VERSAO_TELECONSULTA_LINK).toBe("teleconsulta-link-v1-2026-12-22");
    expect(logs.length).toBe(1);
    expect(logs[0].detalhes).toMatch(/pelo portal: teleconsulta-link-v1-2026-12-22 .* em \d{4}-\d\d-\d\dT.* IP 10\.0\.0\.1$/);
  });
  test("checkout: valor do banco, sem e-mail e volta para o portal", async () => {
    await entrar();
    aceitar("cA", "tecA");
    const r = await checkout.POST(req("POST", { valor: 1 }), ctx("cA"));
    expect(await r.json()).toEqual({ url: "https://checkout.stripe.test/x" });
    expect(criadas[0].e).toMatchObject({ valorCentavos: 15000, email: null });
    expect(criadas[0].voltas).toEqual({
      sucesso: "https://bion.test/meu-acesso?pagamento=sucesso&consulta=cA",
      cancelado: "https://bion.test/meu-acesso?pagamento=cancelado&consulta=cA",
    });
    consultas[0].cobranca = "externa";
    expect((await checkout.POST(req("POST"), ctx("cA"))).status).toBe(409);
  });
  test("sala e ICE: 403 sem aceite, 402 sem pagamento, depois abrem como o paciente da consulta", async () => {
    await entrar();
    expect((await sala.GET(req(), ctx("cA"))).status).toBe(403);
    aceitar("cA", "tecA");
    expect((await sala.GET(req(), ctx("cA"))).status).toBe(402);
    expect((await ice.GET(req(), ctx("cA"))).status).toBe(402);
    consultas[0].pago = true;
    for (const r of [await sala.GET(req(), ctx("cA")), await sala.POST(req("POST", {}), ctx("cA")), await ice.GET(req(), ctx("cA"))]) {
      expect(r.status).toBe(200);
      conferirHeaders(r);
    }
    expect(salas).toEqual(["get:cA:tecA:true", "post:cA:tecA", "ice:cA:tecA"]);
  });
});
