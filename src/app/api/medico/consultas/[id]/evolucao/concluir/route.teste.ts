/**
 * Concluir evolução: a evolução conclui sempre; a consulta e a transferência só
 * se o paciente esteve na sala. Conta de médico inativa é recusada (403).
 * Rodar: bun --conditions=react-server test "./src/app/api/medico/consultas/[id]/evolucao/concluir/route.teste.ts"
 */
import { beforeEach, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

let esteve = false;
let ativo = true;
let transferencias = 0;
let consultaAtualizada = 0;
mock.module("@/lib/server/auth", () => ({
  exigirPapel: async () => ({ id: "m1", nome: "Dra", email: "d@x.com", role: "MEDICO" }),
  registrarAudit: async () => ({ id: "a1" }),
}));
mock.module("@/lib/server/medico-ativo", () => ({
  recusarMedicoInativo: async () => (ativo ? null : Response.json({ erro: "indisponivel" }, { status: 403 })),
  medicoEstaAtivo: async () => ativo,
}));
mock.module("@/lib/server/presenca-consulta", () => ({ pacienteEsteveNaSalaDaConsulta: async () => esteve }));
mock.module("@/lib/server/financeiro", () => ({ criarTransferenciaConsultaSeDevido: async () => void transferencias++ }));
mock.module("@/lib/supabase/broadcast", () => ({ broadcastCanal: async () => {} }));
mock.module("next/server", () => ({ NextRequest: class {}, after: (f: () => void) => f, NextResponse: { json: (b: unknown, i?: ResponseInit) => Response.json(b, i) } }));

const criadoEm = new Date();
const consulta = { id: "c1", medicoId: "m1", pacienteId: "p1", status: "confirmada", dataInicio: new Date("2026-12-01T10:00:00Z") };
const evolucao = { id: "e1", consultaId: "c1", medicoId: "m1", status: "rascunho", conduta: JSON.stringify({ texto: "Repouso e hidratação" }) };
const tx = {
  evolucao: {
    updateMany: async () => ({ count: 1 }),
    findUniqueOrThrow: async () => ({ ...evolucao, status: "concluida", concluidaEm: new Date(), criadoEm, atualizadoEm: criadoEm }),
  },
  pedidoMedicao: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  consulta: { findUnique: async () => consulta, updateMany: async () => (consultaAtualizada++, { count: 1 }) },
  eventoConsulta: { findFirst: async () => null },
};
(globalThis as unknown as { prisma: unknown }).prisma = {
  evolucao: { findFirst: async () => evolucao },
  consulta: { findUnique: async () => consulta },
  $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
};
const { POST } = await import("./route");
const chamar = () => POST({} as NextRequest, { params: Promise.resolve({ id: "c1" }) });

beforeEach(() => {
  esteve = false;
  ativo = true;
  transferencias = 0;
  consultaAtualizada = 0;
});

test("paciente NÃO esteve na sala: evolução conclui, consulta não e sem transferência", async () => {
  const r = await chamar();
  expect(r.status).toBe(200);
  const j = (await r.json()) as { consultaConcluidaAgora: boolean; consulta: { status: string } };
  expect(j.consultaConcluidaAgora).toBe(false);
  expect(j.consulta.status).toBe("confirmada");
  expect(consultaAtualizada).toBe(0);
  expect(transferencias).toBe(0);
});
test("paciente esteve na sala: consulta concluída e transferência criada", async () => {
  esteve = true;
  const j = (await (await chamar()).json()) as { consultaConcluidaAgora: boolean; consulta: { status: string } };
  expect(j.consultaConcluidaAgora).toBe(true);
  expect(j.consulta.status).toBe("concluida");
  expect(consultaAtualizada).toBe(1);
  expect(transferencias).toBe(1);
});
test("médico inativo: 403 sem concluir nada", async () => {
  ativo = false;
  esteve = true;
  expect((await chamar()).status).toBe(403);
  expect(transferencias).toBe(0);
});
