/**
 * PATCH /api/consultas/[id] (acao "atualizar"): o ADMIN não marca consulta
 * como paga à mão e não desmarca pagamento já confirmado. O fluxo do
 * webhook e o do paciente não passam por aqui.
 * Rodar: bun --conditions=react-server test "./src/app/api/consultas/[id]/admin-pago-manual.teste.ts"
 */
import { beforeEach, expect, mock, test } from "bun:test";

mock.module("@/lib/server/auth", () => ({
  exigirSessao: async () => ({ id: "adm1", nome: "Admin", role: "ADMIN" }),
  registrarAudit: async () => ({
    id: "a1", createdAt: new Date(), acao: "x", categoria: "x", severidade: "info", usuarioNome: "Admin", role: "ADMIN",
  }),
}));
mock.module("@/lib/server/rate-limit", () => ({
  limitarAsync: async () => ({ permitido: true, restanteSeg: 0 }),
  resposta429: () => new Response("429", { status: 429 }),
}));

const agora = new Date(Date.now() + 5 * 86_400_000);
const consultaBase = {
  id: "c1", pacienteId: "p1", medicoId: "m1", especialidade: "Clínica Geral", status: "confirmada",
  dataInicio: agora, valor: 150, pago: false,
  medico: { nome: "Dra. Teste", perfilMedico: null }, paciente: { nome: "Paciente Teste" },
};
let consulta = { ...consultaBase };
let pagamento: { id: string; status: string } | null = null;
const escritas: { consulta: unknown[]; pagamento: unknown[]; criouCobranca: number } = { consulta: [], pagamento: [], criouCobranca: 0 };

const tx = {
  consulta: { update: async (a: unknown) => void escritas.consulta.push(a), findUnique: async () => consulta },
  evolucao: { findUnique: async () => null },
};
(globalThis as unknown as { prisma: unknown }).prisma = {
  consulta: { findUnique: async () => consulta },
  pagamento: {
    findUnique: async () => pagamento,
    create: async () => void escritas.criouCobranca++,
    upsert: async () => void escritas.criouCobranca++,
    update: async (a: unknown) => void escritas.pagamento.push(a),
    updateMany: async (a: unknown) => void escritas.pagamento.push(a),
  },
  $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
};

const { PATCH } = await import("./route");
const { NextRequest } = await import("next/server");
const chamar = (body: Record<string, unknown>) =>
  PATCH(
    new NextRequest("http://x/api/consultas/c1", { method: "PATCH", body: JSON.stringify({ acao: "atualizar", ...body }) }),
    { params: Promise.resolve({ id: "c1" }) },
  );

beforeEach(() => {
  consulta = { ...consultaBase };
  pagamento = null;
  escritas.consulta.length = 0;
  escritas.pagamento.length = 0;
  escritas.criouCobranca = 0;
});

test("admin pago:true com pagamento pendente: 409, consulta não fica paga e nada é gravado", async () => {
  pagamento = { id: "pg1", status: "pendente" };
  const r = await chamar({ pago: true });
  expect(r.status).toBe(409);
  expect(JSON.parse(await r.text()).erro).toContain("não pode marcar");
  expect(escritas.consulta).toEqual([]);
  expect(escritas.pagamento).toEqual([]);
  expect(escritas.criouCobranca).toBe(0);
});

test("admin pago:true sem cobrança nenhuma: 409 e não cria cobrança", async () => {
  const r = await chamar({ pago: true });
  expect(r.status).toBe(409);
  expect(escritas.criouCobranca).toBe(0);
  expect(escritas.consulta).toEqual([]);
});

test("admin pago:false com pagamento confirmado: 409 e a consulta continua paga", async () => {
  consulta = { ...consultaBase, pago: true };
  pagamento = { id: "pg1", status: "confirmado" };
  const r = await chamar({ pago: false });
  expect(r.status).toBe(409);
  expect(JSON.parse(await r.text()).erro).toContain("já está confirmado");
  expect(escritas.consulta).toEqual([]);
  expect(escritas.pagamento).toEqual([]);
});

test("admin pago:false com pagamento pendente: marca o pagamento como falhou e grava pago=false", async () => {
  consulta = { ...consultaBase, pago: true };
  pagamento = { id: "pg1", status: "pendente" };
  const r = await chamar({ pago: false });
  expect(r.status).toBe(200);
  expect(escritas.pagamento.length).toBe(1);
  expect(escritas.consulta[0]).toMatchObject({ data: { pago: false } });
});
