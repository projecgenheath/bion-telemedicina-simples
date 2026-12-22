/**
 * Captadores (PR 4) — testes das APIs /api/captador/* com banco simulado:
 *  - bloqueio de captador não aprovado (exigirCaptadorAprovado → 403);
 *  - bloqueio de roubo de paciente (409) e reserva/reuso da carteira;
 *  - propriedade do link (só consultas do próprio captador);
 *  - whitelist LGPD das respostas e headers no-store/no-referrer/noindex.
 * Rodar: bun --conditions=react-server test src/app/api/captador/consultas/captador-pr4.teste.ts
 */
import { beforeEach, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";
import { encontrarCamposProibidos } from "@/lib/captador-agendamento";

process.env.BION_COFRE_CHAVE ??= Buffer.alloc(32, 7).toString("base64");

let papelSessao = "CAPTADOR";
let statusCaptador = "aprovado";

type Vinculo = { id: string; captadorId: string; status: string; expiraEm: Date | null; reservadoEm: Date };
let vinculos: Vinculo[] = [];
let consultasDoCaptador: Record<string, unknown>[] = [];
let consultasWhere: unknown[] = [];
let criados: { modelo: string; data: Record<string, unknown> }[] = [];
let donoDaConsulta: string | null = "cap-1";
const exigirPapelMock = async (...papeis: string[]) => {
  if (!papeis.includes(papelSessao)) throw Object.assign(new Error("Acesso negado"), { status: 403 });
  return { id: "u-cap", nome: "Captador", email: "cap@bion.app", role: papelSessao };
};

const linhaConsulta = (id: string) => ({
  id,
  dataInicio: new Date("2027-01-05T12:00:00Z"),
  status: "em_espera",
  pago: false,
  valor: 200,
  especialidade: "Clínica geral",
  medico: { id: "med-1", nome: "Dra. Ana", perfilMedico: { crm: "CRM 1", especialidade: "Clínica geral" } },
  pacienteSemConta: { nomeCompleto: "Maria da Silva", cpfUltimos4: "4725", cpfCifrado: "NAO-PODE", cpfHash: "NAO-PODE" },
  vinculoCaptador: { status: "reservado", expiraEm: null },
  acessoConsulta: {
    expiraEm: new Date("2027-01-20T12:00:00Z"),
    revogadoEm: null,
    bloqueadoAte: null,
    tentativasFalhas: 0,
    ultimoAcessoEm: null,
    tokenHash: "NAO-PODE",
  },
  comissoesCaptador: [],
  motivoConsulta: "NAO-PODE-QUEIXA",
});

const perfilMedico = {
  crm: "CRM 1",
  especialidade: "Clínica geral",
  valor: 200,
  diasAtendimento: "[]",
  pausasSemanais: "[]",
  horariosDisponiveis: "[]",
};

const tx = {
  $executeRaw: async () => 1,
  $queryRaw: async () => [{ userStatus: "ativo", perfilStatus: "ativo", email: "med@bion.app" }],
  bloqueioAgenda: { findUnique: async () => null },
  perfilMedico: { findUnique: async () => perfilMedico },
  consulta: {
    findFirst: async () => null,
    create: async (q: { data: Record<string, unknown> }) => {
      criados.push({ modelo: "consulta", data: q.data });
      return { id: "c-nova" };
    },
    findUniqueOrThrow: async () => linhaConsulta("c-nova"),
  },
  remarcacaoPendente: { findFirst: async () => null },
  vinculoCaptadorPaciente: {
    findMany: async () => vinculos,
    create: async (q: { data: Record<string, unknown> }) => {
      criados.push({ modelo: "vinculo", data: q.data });
      return { id: "v-novo" };
    },
    updateMany: async () => ({ count: 1 }),
  },
  pacienteSemConta: {
    findUnique: async () => null,
    create: async (q: { data: Record<string, unknown> }) => {
      criados.push({ modelo: "paciente", data: q.data });
      return { id: "psc-1" };
    },
    update: async () => ({}),
  },
  user: { create: async () => ({ id: "tech-1" }) },
  acessoConsulta: {
    create: async (q: { data: Record<string, unknown> }) => {
      criados.push({ modelo: "acesso", data: q.data });
      return { id: "ac-1", expiraEm: q.data.expiraEm, revogadoEm: null, bloqueadoAte: null, tentativasFalhas: 0, ultimoAcessoEm: null };
    },
    upsert: async (q: { create: Record<string, unknown> }) => {
      criados.push({ modelo: "acesso-upsert", data: q.create });
      return { id: "ac-1", expiraEm: q.create.expiraEm, revogadoEm: null, bloqueadoAte: null, tentativasFalhas: 0, ultimoAcessoEm: null };
    },
    update: async () => ({ id: "ac-1", expiraEm: new Date("2027-01-20T12:00:00Z"), revogadoEm: new Date(), bloqueadoAte: null, tentativasFalhas: 0, ultimoAcessoEm: null }),
  },
  sessaoPacienteLink: { deleteMany: async () => ({ count: 0 }) },
  sessaoPacienteCpf: { deleteMany: async () => ({ count: 0 }) },
};

(globalThis as unknown as { prisma: unknown }).prisma = {
  ...tx,
  perfilCaptador: {
    findUnique: async () => ({
      id: "cap-1",
      usuarioId: "u-cap",
      status: statusCaptador,
      slug: "captador-teste",
      nomeExibicao: "Captador Teste",
      telefoneContato: null,
      cpfCifrado: null,
      tipoChavePix: null,
      chavePix: null,
      motivoStatus: null,
      aprovadoEm: null,
      rejeitadoEm: null,
      suspensoEm: null,
      criadoEm: new Date(),
    }),
  },
  user: {
    ...tx.user,
    findFirst: async () => ({ id: "med-1", nome: "Dra. Ana", perfilMedico }),
  },
  consulta: {
    ...tx.consulta,
    findMany: async (q: { where: unknown }) => {
      consultasWhere.push(q.where);
      return consultasDoCaptador;
    },
    count: async () => consultasDoCaptador.length,
    findFirst: async (q: { where: { id: string; captadorId: string } }) =>
      donoDaConsulta === q.where.captadorId
        ? {
            id: q.where.id,
            status: "em_espera",
            dataInicio: new Date("2027-01-05T12:00:00Z"),
            medico: { nome: "Dra. Ana", perfilMedico: { crm: "CRM 1" } },
            pacienteSemConta: { nomeCompleto: "Maria da Silva" },
            acessoConsulta: { id: "ac-1" },
          }
        : null,
    findUniqueOrThrow: async () => linhaConsulta("c-1"),
  },
  vinculoCaptadorPaciente: { ...tx.vinculoCaptadorPaciente, count: async () => 0 },
  comissaoCaptador: { groupBy: async () => [] },
  $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
};

const authReal = await import("@/lib/server/auth");
mock.module("@/lib/server/auth", () => ({ ...authReal, exigirPapel: exigirPapelMock, registrarAudit: async () => ({}) }));

const { GET, POST } = await import("./route");
const { POST: REEMITIR } = await import("./[id]/link/reemitir/route");
const { POST: REVOGAR } = await import("./[id]/link/revogar/route");
const medicosMod = await import("@/app/api/captador/medicos/route");
const MEDICOS = medicosMod.GET;

const corpoValido = {
  medicoId: "med-1",
  data: "2027-01-05",
  horario: "09:00",
  nomeCompleto: "Maria da Silva",
  cpf: "529.982.247-25",
  dataNascimento: "1990-05-10",
};

const post = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/captador/consultas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

function esperarHeadersSeguros(res: Response) {
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
}

beforeEach(() => {
  papelSessao = "CAPTADOR";
  statusCaptador = "aprovado";
  vinculos = [];
  consultasDoCaptador = [];
  consultasWhere = [];
  criados = [];
  donoDaConsulta = "cap-1";
});

test("captador pendente/rejeitado/suspenso recebe 403 em todas as APIs", async () => {
  for (const s of ["pendente", "rejeitado", "suspenso"]) {
    statusCaptador = s;
    const respostas = [
      await GET(new NextRequest("http://localhost/api/captador/consultas")),
      await post(corpoValido),
      await MEDICOS(),
      await REEMITIR(new NextRequest("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: "c-1" }) }),
      await REVOGAR(new NextRequest("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: "c-1" }) }),
    ];
    for (const r of respostas) {
      expect(r.status).toBe(403);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  }
  expect(criados).toEqual([]);
});

test("quem não é captador recebe 403", async () => {
  papelSessao = "PACIENTE";
  expect((await post(corpoValido)).status).toBe(403);
  expect((await MEDICOS()).status).toBe(403);
});

test("409 quando outro captador tem vínculo ativo não expirado (mensagem neutra)", async () => {
  vinculos = [{ id: "v-outro", captadorId: "cap-outro", status: "ativo", expiraEm: new Date("2099-01-01"), reservadoEm: new Date() }];
  const r = await post(corpoValido);
  expect(r.status).toBe(409);
  const j = (await r.json()) as { erro: string };
  expect(j.erro).toBe("Este paciente já possui vínculo ativo com outro captador na plataforma.");
  expect(JSON.stringify(j)).not.toContain("cap-outro");
  esperarHeadersSeguros(r);
  expect(criados.find((c) => c.modelo === "consulta")).toBeUndefined();
});

test("permite quando o vínculo ativo é do mesmo captador (reutiliza)", async () => {
  vinculos = [{ id: "v-meu", captadorId: "cap-1", status: "ativo", expiraEm: new Date("2099-01-01"), reservadoEm: new Date() }];
  const r = await post(corpoValido);
  expect(r.status).toBe(200);
  const c = criados.find((x) => x.modelo === "consulta");
  expect(c?.data.vinculoCaptadorId).toBe("v-meu");
  expect(criados.find((x) => x.modelo === "vinculo")).toBeUndefined();
});

test("permite quando o vínculo ativo de outro captador já expirou e cria reserva", async () => {
  vinculos = [{ id: "v-outro", captadorId: "cap-outro", status: "ativo", expiraEm: new Date("2020-01-01"), reservadoEm: new Date() }];
  const r = await post(corpoValido);
  expect(r.status).toBe(200);
  const v = criados.find((x) => x.modelo === "vinculo");
  expect(v?.data.status).toBe("reservado");
  expect(v?.data.captadorId).toBe("cap-1");
});

test("CPF livre cria reserva, paciente protegido, consulta aguardando pagamento e link/QR uma vez", async () => {
  const r = await post(corpoValido);
  expect(r.status).toBe(200);
  esperarHeadersSeguros(r);
  const j = (await r.json()) as Record<string, unknown> & { comprovante: { linkAcesso: string; qrCodeDataUrl: string } };
  expect(encontrarCamposProibidos(j)).toEqual([]);
  expect(JSON.stringify(j)).not.toContain("NAO-PODE");
  expect(JSON.stringify(j)).not.toContain("52998224725");
  expect(j.comprovante.linkAcesso).toMatch(/^https:\/\/bionsaude\.app\/c\/[A-Za-z0-9_-]{43}$/);

  const pac = criados.find((x) => x.modelo === "paciente")!.data;
  expect(pac.cpfCifrado).toBeTruthy();
  expect(String(pac.cpfCifrado)).not.toContain("52998224725");
  expect(pac.cpfHash).not.toBe("52998224725");
  expect(pac.cpfUltimos4).toBe("4725");

  const c = criados.find((x) => x.modelo === "consulta")!.data;
  expect(c.captadorId).toBe("cap-1");
  expect(c.pacienteSemContaId).toBe("psc-1");
  expect(c.vinculoCaptadorId).toBe("v-novo");
  expect(c.pago).toBe(false);
  expect(c.cobranca).toBe("stripe");

  const acesso = criados.find((x) => x.modelo === "acesso")!.data;
  expect(String(acesso.tokenHash)).toMatch(/^[0-9a-f]{64}$/);
  expect(j.comprovante.linkAcesso).not.toContain(String(acesso.tokenHash));
});

test("validação: CPF inválido → 400", async () => {
  const r = await post({ ...corpoValido, cpf: "111.111.111-11" });
  expect(r.status).toBe(400);
});

test("GET lista só consultas do captador logado e respeita a whitelist LGPD", async () => {
  consultasDoCaptador = [linhaConsulta("c-1")];
  const r = await GET(new NextRequest("http://localhost/api/captador/consultas?busca=maria"));
  expect(r.status).toBe(200);
  esperarHeadersSeguros(r);
  const j = (await r.json()) as { consultas: { paciente: { cpfFinal: string } }[] };
  expect((consultasWhere[0] as { captadorId: string }).captadorId).toBe("cap-1");
  expect(encontrarCamposProibidos(j)).toEqual([]);
  expect(JSON.stringify(j)).not.toContain("NAO-PODE");
  expect(j.consultas[0].paciente.cpfFinal).toBe("•••.•••.•••-4725");
});

test("reemitir/revogar recusam consulta de outro captador (404) e funcionam para o dono", async () => {
  donoDaConsulta = "cap-outro";
  const ctx = { params: Promise.resolve({ id: "c-1" }) };
  expect((await REEMITIR(new NextRequest("http://localhost/x", { method: "POST" }), ctx)).status).toBe(404);
  expect((await REVOGAR(new NextRequest("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: "c-1" }) })).status).toBe(404);

  donoDaConsulta = "cap-1";
  const re = await REEMITIR(new NextRequest("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: "c-1" }) });
  expect(re.status).toBe(200);
  esperarHeadersSeguros(re);
  const jr = (await re.json()) as Record<string, unknown>;
  expect(encontrarCamposProibidos(jr)).toEqual([]);
  expect(JSON.stringify(jr)).not.toContain("NAO-PODE");

  const rv = await REVOGAR(new NextRequest("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: "c-1" }) });
  expect(rv.status).toBe(200);
  esperarHeadersSeguros(rv);
  expect(((await rv.json()) as { acesso: { status: string } }).acesso.status).toBe("revogado");
});
