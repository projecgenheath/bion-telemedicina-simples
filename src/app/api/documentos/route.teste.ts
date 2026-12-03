/**
 * Receita/atestado: só com consulta já iniciada/concluída ou mensagem do paciente;
 * consulta futura/cancelada não basta; exames e médico inativo como antes.
 * Rodar: bun --conditions=react-server test ./src/app/api/documentos/route.teste.ts
 */
import { beforeEach, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

let ativo = true;
type C = { id: string; medicoId: string; pacienteId: string; status: string; dataInicio: Date };
let consultas: C[] = [];
let mensagens: { deId: string; paraId: string }[] = [];
const criados: Record<string, unknown>[] = [];
const H = 3_600_000;
const passado = () => new Date(Date.now() - H);
const futuro = () => new Date(Date.now() + 48 * H);

mock.module("@/lib/server/auth", () => ({ exigirPapel: async () => ({ id: "m1", nome: "Dra", role: "MEDICO" }) }));
mock.module("@/lib/server/medico-ativo", () => ({ recusarMedicoInativo: async () => (ativo ? null : Response.json({ erro: "x" }, { status: 403 })) }));
mock.module("@/lib/server/dados", () => ({ aplicarSideEffects: async () => ({}), documentoWire: (d: unknown) => d }));

type Where = { id?: string; medicoId?: string; pacienteId?: string; status?: { not: string }; OR?: unknown[] };
const casa = (c: C, w: Where, agora = new Date()) =>
  (!w.id || c.id === w.id) && (!w.medicoId || c.medicoId === w.medicoId) && (!w.pacienteId || c.pacienteId === w.pacienteId) &&
  (!w.status || c.status !== w.status.not) && (!w.OR || c.dataInicio <= agora || c.status === "concluida");
(globalThis as unknown as { prisma: unknown }).prisma = {
  user: { findFirst: async () => ({ id: "p1", nome: "Ana" }) },
  consulta: { findFirst: async ({ where }: { where: Where }) => consultas.find((c) => casa(c, where)) ?? null },
  mensagem: { findFirst: async ({ where }: { where: { deId: string; paraId: string } }) => mensagens.find((m) => m.deId === where.deId && m.paraId === where.paraId) ?? null },
  documento: { create: async ({ data }: { data: Record<string, unknown> }) => (criados.push(data), { id: "d1", ...data }) },
};
const { POST } = await import("./route");

const chamar = (extra: Record<string, unknown> = {}) =>
  POST(
    new Request("http://x/api/documentos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tipo: "receita", titulo: "R", conteudo: "c", pacienteId: "p1", medicamento: "Dipirona", posologia: "1x", ...extra }),
    }) as unknown as NextRequest,
  );
const consulta = (id: string, status: string, dataInicio: Date): C => ({ id, medicoId: "m1", pacienteId: "p1", status, dataInicio });

beforeEach(() => {
  ativo = true;
  consultas = [];
  mensagens = [];
  criados.length = 0;
});

test("só consulta futura: receita e atestado recusados (403), nada gravado", async () => {
  consultas = [consulta("f", "confirmada", futuro())];
  expect((await chamar()).status).toBe(403);
  expect((await chamar({ tipo: "atestado" })).status).toBe(403);
  const r = await chamar({ consultaId: "f" });
  expect(r.status).toBe(403);
  expect(((await r.json()) as { erro: string }).erro).not.toContain("agendada");
  expect(criados).toHaveLength(0);
});
test("consulta cancelada já passada não conta", async () => {
  consultas = [consulta("x", "cancelada", passado())];
  expect((await chamar()).status).toBe(403);
});
test("consulta já iniciada: permitida (sala manda o consultaId)", async () => {
  consultas = [consulta("a", "confirmada", passado())];
  expect((await chamar({ consultaId: "a" })).status).toBe(200);
  expect(criados[0].consultaId).toBe("a");
});
test("consulta concluída: permitida", async () => {
  consultas = [consulta("c", "concluida", passado())];
  expect((await chamar({ tipo: "atestado" })).status).toBe(200);
});
test("consultaId futura + OUTRA consulta iniciada: permite, sem ligar a futura", async () => {
  consultas = [consulta("f", "confirmada", futuro()), consulta("a", "concluida", passado())];
  expect((await chamar({ consultaId: "f" })).status).toBe(200);
  expect(criados[0].consultaId).toBeNull();
});
test("mensagem do paciente ao médico libera mesmo com consulta futura", async () => {
  consultas = [consulta("f", "confirmada", futuro())];
  mensagens = [{ deId: "p1", paraId: "m1" }];
  expect((await chamar()).status).toBe(200);
});
test("mensagem escrita pelo próprio médico NÃO libera", async () => {
  consultas = [consulta("f", "confirmada", futuro())];
  mensagens = [{ deId: "m1", paraId: "p1" }];
  expect((await chamar()).status).toBe(403);
});
test("exame com consulta futura segue permitido (regra só de receita/atestado)", async () => {
  consultas = [consulta("f", "confirmada", futuro())];
  expect((await chamar({ tipo: "exame_solicitado" })).status).toBe(200);
});
test("sem nenhuma consulta: 403 de vínculo", async () => {
  expect((await chamar({ tipo: "exame_solicitado" })).status).toBe(403);
});
test("médico inativo: 403 antes de tudo", async () => {
  ativo = false;
  consultas = [consulta("a", "concluida", passado())];
  expect((await chamar()).status).toBe(403);
  expect(criados).toHaveLength(0);
});
