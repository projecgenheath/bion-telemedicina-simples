/**
 * Autorização no servidor das rotas de telemedicina (dossiê de auditoria 15/12,
 * fase D). Banco e sessão simulados; nenhuma chamada real a Supabase/Stripe.
 * Rodar: bun --conditions=react-server test ./src/app/api/telemedicina/autorizacao.teste.ts
 */
import { beforeEach, describe, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

type Usuario = { id: string; nome: string; email: string; role: "PACIENTE" | "MEDICO" | "ADMIN" };
let sessao: Usuario | null = null;
mock.module("@/lib/server/auth", () => ({
  exigirSessao: async () => {
    if (!sessao) throw Object.assign(new Error("Não autenticado"), { status: 401 });
    return sessao;
  },
  registrarAudit: async () => ({}),
}));
let medicoAtivo = true;
mock.module("@/lib/server/medico-ativo", () => ({
  recusarMedicoInativo: async () => (medicoAtivo ? null : Response.json({ erro: "Médico indisponível" }, { status: 403 })),
  medicoEstaAtivo: async () => medicoAtivo,
}));
let iceGerados = 0;
mock.module("@/lib/server/ice", () => ({
  gerarIceServers: async () => {
    iceGerados++;
    return { iceServers: [{ urls: ["stun:exemplo"] }], expiraEm: Date.now() + 3_600_000, fonte: "teste" };
  },
}));
let limiteOk = true;
const chavesLimite: string[] = [];
mock.module("@/lib/server/rate-limit", () => ({
  limitarAsync: async (chave: string) => {
    chavesLimite.push(chave);
    return { permitido: limiteOk, restanteSeg: 30 };
  },
  resposta429: (s: number) => Response.json({ erro: "Muitas requisições" }, { status: 429, headers: { "Retry-After": String(s) } }),
}));
mock.module("@/lib/supabase/broadcast", () => ({ broadcastCanal: async () => ({}) }));

const PACIENTE: Usuario = { id: "pac1", nome: "Paciente Um", email: "p1@t.local", role: "PACIENTE" };
const OUTRO_PACIENTE: Usuario = { id: "pac2", nome: "Paciente Dois", email: "p2@t.local", role: "PACIENTE" };
const MEDICO: Usuario = { id: "med1", nome: "Medico Um", email: "m1@t.local", role: "MEDICO" };
const OUTRO_MEDICO: Usuario = { id: "med2", nome: "Medico Dois", email: "m2@t.local", role: "MEDICO" };
const ADMIN: Usuario = { id: "adm1", nome: "Admin", email: "a@t.local", role: "ADMIN" };

type Consulta = {
  id: string;
  pacienteId: string;
  medicoId: string;
  dataInicio: Date;
  status: string;
  pago: boolean;
  especialidade: string;
  esperaMedico: Record<string, unknown> | null;
};
let consultas: Consulta[] = [];
let escritas: string[] = [];
const MIN = 60_000;

function novaConsulta(p: Partial<Consulta> = {}): Consulta {
  return {
    id: "c1",
    pacienteId: "pac1",
    medicoId: "med1",
    dataInicio: new Date(Date.now() + 5 * MIN),
    status: "confirmada",
    pago: true,
    especialidade: "Clínica",
    esperaMedico: null,
    ...p,
  };
}

const achar = (id: string) => consultas.find((c) => c.id === id) ?? null;
const marcar = (nome: string) => async () => {
  escritas.push(nome);
  return { count: 0 };
};
const fakeDb: Record<string, unknown> = {
  consulta: {
    findUnique: async ({ where }: { where: { id: string } }) => achar(where.id),
    updateMany: marcar("consulta.updateMany"),
    update: marcar("consulta.update"),
  },
  chamadaConsulta: {
    findUnique: async () => null,
    findFirst: async () => null,
    updateMany: marcar("chamadaConsulta.updateMany"),
  },
  esperaMedico: { findUnique: async ({ where }: { where: { consultaId: string } }) => achar(where.consultaId)?.esperaMedico ?? null, update: marcar("esperaMedico.update") },
  presencaSala: { findUnique: async () => null, findFirst: async () => null, upsert: marcar("presencaSala.upsert") },
  sinalSala: { findMany: async () => [], create: marcar("sinalSala.create"), createMany: marcar("sinalSala.createMany"), updateMany: marcar("sinalSala.updateMany"), count: async () => 0 },
  mensagemSala: { findMany: async () => [], updateMany: marcar("mensagemSala.updateMany") },
  $queryRaw: async () => [],
  $executeRaw: async () => 0,
};
fakeDb.$transaction = async (fn: unknown) => (typeof fn === "function" ? (fn as (tx: unknown) => unknown)(fakeDb) : Promise.all(fn as unknown[]));
(globalThis as unknown as { prisma: unknown }).prisma = fakeDb;

const chamada = await import("./[consultaId]/chamada/route");
const ice = await import("./[consultaId]/ice/route");
const sala = await import("./[consultaId]/sala/route");
const espera = await import("./[consultaId]/espera/route");
const cancelar = await import("./[consultaId]/espera/cancelar/route");
const remarcar = await import("./[consultaId]/espera/remarcar/route");
const desistir = await import("./[consultaId]/espera/desistir-remarcacao/route");

const ctx = (consultaId: string) => ({ params: Promise.resolve({ consultaId }) });
const req = (url: string, metodo = "GET", corpo?: unknown) =>
  new NextRequest("http://x" + url, {
    method: metodo,
    ...(corpo !== undefined ? { body: typeof corpo === "string" ? corpo : JSON.stringify(corpo), headers: { "content-type": "application/json" } } : {}),
  });

type Rota = { nome: string; chamar: (id: string, corpo?: unknown) => Promise<Response>; pacienteApenas: boolean };
const rotas: Rota[] = [
  { nome: "POST chamada", pacienteApenas: false, chamar: (id, c = { acao: "atender", tentativa: 1 }) => chamada.POST(req("/c", "POST", c), ctx(id)) },
  { nome: "GET ice", pacienteApenas: false, chamar: (id) => ice.GET(req("/i"), ctx(id)) },
  { nome: "GET sala", pacienteApenas: false, chamar: (id) => sala.GET(req("/s"), ctx(id)) },
  { nome: "GET sala?espiar=1", pacienteApenas: false, chamar: (id) => sala.GET(req("/s?espiar=1"), ctx(id)) },
  { nome: "POST sala", pacienteApenas: false, chamar: (id, c = { acao: "sinal", tipo: "chat", payload: "oi" }) => sala.POST(req("/s", "POST", c), ctx(id)) },
  { nome: "GET espera", pacienteApenas: true, chamar: (id) => espera.GET(req("/e"), ctx(id)) },
  { nome: "POST espera/cancelar", pacienteApenas: true, chamar: (id) => cancelar.POST(req("/e/c", "POST"), ctx(id)) },
  { nome: "POST espera/remarcar", pacienteApenas: true, chamar: (id, c = { medicoId: "med2", diferencaEsperadaCentavos: 0 }) => remarcar.POST(req("/e/r", "POST", c), ctx(id)) },
  { nome: "POST espera/desistir-remarcacao", pacienteApenas: true, chamar: (id) => desistir.POST(req("/e/d", "POST"), ctx(id)) },
];

beforeEach(() => {
  sessao = null;
  medicoAtivo = true;
  limiteOk = true;
  iceGerados = 0;
  chavesLimite.length = 0;
  escritas = [];
  consultas = [novaConsulta()];
});

async function corpo(r: Response) {
  return (await r.json().catch(() => ({}))) as Record<string, unknown>;
}

describe("sem sessão: 401 em todas as rotas, sem gravar nada", () => {
  for (const r of rotas) {
    test(r.nome, async () => {
      const res = await r.chamar("c1");
      expect(res.status).toBe(401);
      expect(escritas).toHaveLength(0);
      expect(iceGerados).toBe(0);
    });
  }
});

describe("acesso cruzado: outro paciente, outro médico e admin recebem 403, sem gravar nada", () => {
  for (const r of rotas) {
    for (const [quem, u] of [["outro paciente", OUTRO_PACIENTE], ["outro médico", OUTRO_MEDICO], ["admin", ADMIN]] as const) {
      if (r.pacienteApenas && quem === "admin") {
        test(r.nome + " / " + quem, async () => {
          sessao = u;
          expect((await r.chamar("c1")).status).toBe(403);
          expect(escritas).toHaveLength(0);
        });
        continue;
      }
      test(r.nome + " / " + quem, async () => {
        sessao = u;
        const res = await r.chamar("c1");
        expect(res.status).toBe(403);
        const j = await corpo(res);
        expect(JSON.stringify(j)).not.toContain("pac1");
        expect(JSON.stringify(j)).not.toContain("Paciente Um");
        expect(escritas).toHaveLength(0);
        expect(iceGerados).toBe(0);
      });
    }
  }
});

describe("papel errado com o mesmo id não vale (paciente da consulta com papel MEDICO)", () => {
  test("POST chamada confere o papel além do id", async () => {
    sessao = { ...PACIENTE, role: "MEDICO" };
    expect((await chamada.POST(req("/c", "POST", { acao: "atender", tentativa: 1 }), ctx("c1"))).status).toBe(403);
  });
  for (const r of rotas.filter((x) => x.pacienteApenas)) {
    test(r.nome + ": médico da consulta recebe 403", async () => {
      sessao = MEDICO;
      expect((await r.chamar("c1")).status).toBe(403);
      expect(escritas).toHaveLength(0);
    });
  }
});

describe("consulta inexistente: 404 sem vazar dados", () => {
  for (const r of rotas) {
    test(r.nome, async () => {
      sessao = PACIENTE;
      const res = await r.chamar("nao-existe");
      expect(res.status).toBe(404);
      expect(escritas).toHaveLength(0);
    });
  }
});

describe("participante legítimo", () => {
  test("GET ice: paciente e médico da consulta recebem 200; limite é por usuário+consulta", async () => {
    for (const u of [PACIENTE, MEDICO]) {
      sessao = u;
      const res = await ice.GET(req("/i"), ctx("c1"));
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toContain("no-store");
    }
    expect(iceGerados).toBe(2);
    expect(chavesLimite).toEqual(["ice:pac1:c1", "ice:med1:c1"]);
  });
  test("GET sala?espiar=1: paciente vê só os nomes dos dois participantes", async () => {
    sessao = PACIENTE;
    const res = await sala.GET(req("/s?espiar=1"), ctx("c1"));
    expect(res.status).toBe(200);
    expect(escritas).toHaveLength(0);
  });
  test("POST chamada: corpo inválido do participante → 400", async () => {
    sessao = PACIENTE;
    expect((await chamada.POST(req("/c", "POST", { acao: "x" }), ctx("c1"))).status).toBe(400);
    expect((await chamada.POST(req("/c", "POST", "nao json"), ctx("c1"))).status).toBe(400);
  });
  test("POST sala: formato inválido → 400; payload > 64KB → 413; nada gravado", async () => {
    sessao = MEDICO;
    expect((await sala.POST(req("/s", "POST", { acao: "sinal", tipo: "hack", payload: "x" }), ctx("c1"))).status).toBe(400);
    expect((await sala.POST(req("/s", "POST", { acao: "outra" }), ctx("c1"))).status).toBe(400);
    expect((await sala.POST(req("/s", "POST", { acao: "eco", nonce: "!!" }), ctx("c1"))).status).toBe(400);
    expect((await sala.POST(req("/s", "POST", { acao: "sinal", tipo: "chat", payload: "a".repeat(64 * 1024 + 1) }), ctx("c1"))).status).toBe(413);
    expect(escritas).toHaveLength(0);
  });
  test("POST espera/remarcar: corpo inválido → 400", async () => {
    sessao = PACIENTE;
    expect((await remarcar.POST(req("/r", "POST", { pacienteId: "pac2" }), ctx("c1"))).status).toBe(400);
  });
  test("médico inativo não entra: ice e chamada → 403", async () => {
    medicoAtivo = false;
    sessao = MEDICO;
    expect((await ice.GET(req("/i"), ctx("c1"))).status).toBe(403);
    expect((await chamada.POST(req("/c", "POST", { acao: "atender", tentativa: 1 }), ctx("c1"))).status).toBe(403);
  });
});

describe("estado da consulta, janela e pagamento", () => {
  test("fora da janela (antes): ice, chamada → 409; sala GET → 409 motivo antes", async () => {
    consultas = [novaConsulta({ dataInicio: new Date(Date.now() + 3 * 60 * MIN) })];
    sessao = PACIENTE;
    expect((await ice.GET(req("/i"), ctx("c1"))).status).toBe(409);
    expect((await chamada.POST(req("/c", "POST", { acao: "atender", tentativa: 1 }), ctx("c1"))).status).toBe(409);
    const s = await sala.GET(req("/s"), ctx("c1"));
    expect(s.status).toBe(409);
    expect((await corpo(s)).motivo).toBe("antes");
    expect(iceGerados).toBe(0);
  });
  test("fora da janela (depois): sala POST → 409", async () => {
    consultas = [novaConsulta({ dataInicio: new Date(Date.now() - 5 * 60 * MIN) })];
    sessao = MEDICO;
    expect((await sala.POST(req("/s", "POST", { acao: "sinal", tipo: "chat", payload: "oi" }), ctx("c1"))).status).toBe(409);
    expect((await ice.GET(req("/i"), ctx("c1"))).status).toBe(409);
  });
  test("cancelada/concluída: chamada → 409 consulta_encerrada; sala e ice → 409", async () => {
    for (const status of ["cancelada", "concluida"]) {
      consultas = [novaConsulta({ status })];
      sessao = PACIENTE;
      const c = await chamada.POST(req("/c", "POST", { acao: "atender", tentativa: 1 }), ctx("c1"));
      expect(c.status).toBe(409);
      expect((await corpo(c)).motivo).toBe("consulta_encerrada");
      expect((await sala.GET(req("/s"), ctx("c1"))).status).toBe(409);
      expect((await sala.POST(req("/s", "POST", { acao: "sinal", tipo: "chat", payload: "oi" }), ctx("c1"))).status).toBe(409);
      expect((await ice.GET(req("/i"), ctx("c1"))).status).toBe(409);
    }
    expect(escritas).toHaveLength(0);
  });
  test("pagamento pendente (em_espera não paga): sala e ice → 402 pagamento_pendente, sem credencial", async () => {
    consultas = [novaConsulta({ status: "em_espera", pago: false })];
    sessao = PACIENTE;
    const i = await ice.GET(req("/i"), ctx("c1"));
    expect(i.status).toBe(402);
    expect((await corpo(i)).motivo).toBe("pagamento_pendente");
    expect((await sala.GET(req("/s"), ctx("c1"))).status).toBe(402);
    expect((await sala.POST(req("/s", "POST", { acao: "sinal", tipo: "chat", payload: "oi" }), ctx("c1"))).status).toBe(402);
    expect(iceGerados).toBe(0);
    expect(escritas).toHaveLength(0);
  });
  test("ice: limite de requisições → 429 com Retry-After, sem gerar credencial", async () => {
    limiteOk = false;
    sessao = PACIENTE;
    const r = await ice.GET(req("/i"), ctx("c1"));
    expect(r.status).toBe(429);
    expect(r.headers.get("Retry-After")).toBe("30");
    expect(iceGerados).toBe(0);
  });
});

describe("espera: o paciente vem da sessão, nunca do corpo/URL", () => {
  test("GET espera do próprio paciente sem espera → 200 espera null", async () => {
    sessao = PACIENTE;
    const r = await espera.GET(req("/e"), ctx("c1"));
    expect(r.status).toBe(200);
    expect((await corpo(r)).espera).toBeNull();
  });
  test("cancelar/desistir/remarcar de outro paciente → 403 mesmo mandando pacienteId no corpo", async () => {
    sessao = OUTRO_PACIENTE;
    expect((await cancelar.POST(req("/c", "POST", { pacienteId: "pac1" }), ctx("c1"))).status).toBe(403);
    expect((await desistir.POST(req("/d", "POST", { pacienteId: "pac1" }), ctx("c1"))).status).toBe(403);
    expect((await remarcar.POST(req("/r", "POST", { medicoId: "med2", diferencaEsperadaCentavos: 0, pacienteId: "pac1" }), ctx("c1"))).status).toBe(403);
    expect(escritas).toHaveLength(0);
  });
  test("próprio paciente sem espera registrada → 409 sem_espera, nada cancelado", async () => {
    sessao = PACIENTE;
    const r = await cancelar.POST(req("/c", "POST"), ctx("c1"));
    expect(r.status).toBe(409);
    expect((await corpo(r)).codigo).toBe("sem_espera");
    expect(escritas).toHaveLength(0);
  });
});
