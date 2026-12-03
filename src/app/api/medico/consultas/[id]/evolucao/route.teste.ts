/**
 * GET evolução alinhado ao #280: sem vínculo (consulta paga e não cancelada),
 * medicamentos e perfil clínico vazios (só o nome), anamnese escondida,
 * historicoBloqueado, documentos só os que ESTE médico emitiu nesta consulta.
 * Rodar: bun --conditions=react-server test "./src/app/api/medico/consultas/[id]/evolucao/route.teste.ts"
 */
import { beforeEach, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

let vinculado = false;
mock.module("@/lib/server/auth", () => ({
  exigirPapel: async () => ({ id: "m1", nome: "Dra", email: "d@x.com", role: "MEDICO" }),
  registrarAudit: async () => ({ id: "a1" }),
}));
mock.module("@/lib/server/medico-ativo", () => ({ recusarMedicoInativo: async () => null, medicoEstaAtivo: async () => true }));
mock.module("@/lib/server/vinculo-medico-paciente", () => ({ medicoVinculadoAoPaciente: async () => vinculado }));

const inicio = new Date("2020-01-15T00:00:00Z");
const nasc = new Date("1990-05-20T00:00:00Z");
const perfil = {
  dataNascimento: nasc, idade: 36, genero: "F",
  alergias: JSON.stringify(["dipirona"]), comorbidades: JSON.stringify(["HAS"]),
  peso: 70, altura: 165, tipoSanguineo: "O+",
};
const meds = [{
  id: "mu1", nome: "Losartana", dose: "50mg", via: "oral", posologia: "{}", usoContinuo: true,
  controlado: false, origem: "paciente", inicio, fim: null,
}];
const anamnese = { status: "concluida", coleta: JSON.stringify({ queixa: "febre" }), documentos: "[]", updatedAt: inicio };
const docDeste = {
  id: "d1", tipo: "receita", titulo: "Receita desta consulta", medicamento: "x", posologia: "y", duracao: null,
  cid: null, controlado: false, consultaId: "c1", medicoId: "m1", createdAt: inicio, medico: { nome: "Dra" },
};
let filtroDocs: Record<string, unknown> | null = null;
(globalThis as unknown as { prisma: unknown }).prisma = {
  consulta: {
    findFirst: async () => ({ id: "c1", medicoId: "m1", pacienteId: "p1", status: "confirmada", dataInicio: inicio, tipoAtendimento: "consulta", consultaOrigemId: null }),
    findMany: async () => [],
  },
  evolucao: { findUnique: async () => null },
  user: { findUnique: async () => ({ id: "p1", nome: "Ana", perfilPaciente: perfil }) },
  medicao: { findMany: async () => [] },
  exameLaboratorial: { findMany: async () => [] },
  documento: {
    findMany: async (q: { where: Record<string, unknown> }) => {
      filtroDocs = q.where;
      return q.where.consultaId ? [docDeste] : [];
    },
  },
  medicamentoEmUso: { findMany: async () => meds },
  pedidoMedicao: { findMany: async () => [] },
  anamnese: { findUnique: async () => anamnese },
};
const { GET } = await import("./route");
const chamar = () => GET({} as NextRequest, { params: Promise.resolve({ id: "c1" }) });

beforeEach(() => {
  vinculado = false;
  filtroDocs = null;
});

test("sem vínculo: perfil só com o nome, medicamentos vazios, anamnese escondida, historicoBloqueado, docs só desta consulta/médico", async () => {
  const r = await chamar();
  expect(r.status).toBe(200);
  const j = (await r.json()) as {
    historicoBloqueado: boolean;
    paciente: Record<string, unknown>;
    medicamentosEmUso: unknown[];
    anamnese: unknown;
    historico: unknown[];
    documentos: { id: string }[];
  };
  expect(j.historicoBloqueado).toBe(true);
  expect(j.medicamentosEmUso).toEqual([]);
  expect(j.anamnese).toBeNull();
  expect(j.historico).toEqual([]);
  expect(filtroDocs).toEqual({ pacienteId: "p1", consultaId: "c1", medicoId: "m1" });
  expect(j.documentos.map((d) => d.id)).toEqual(["d1"]);
  expect(j.paciente).toEqual({
    id: "p1", nome: "Ana", dataNascimento: null, idade: null, genero: "",
    alergias: [], comorbidades: [], peso: null, altura: null, tipoSanguineo: "",
  });
});

test("com vínculo: medicamentos, perfil clínico e anamnese passam; historicoBloqueado false", async () => {
  vinculado = true;
  const j = (await (await chamar()).json()) as {
    historicoBloqueado: boolean;
    paciente: Record<string, unknown>;
    medicamentosEmUso: { nome: string }[];
    anamnese: { status: string } | null;
  };
  expect(j.historicoBloqueado).toBe(false);
  expect(j.medicamentosEmUso[0]?.nome).toBe("Losartana");
  expect(j.anamnese?.status).toBe("concluida");
  expect(filtroDocs).toEqual({ pacienteId: "p1" });
  expect(j.paciente).toEqual({
    id: "p1", nome: "Ana", dataNascimento: "1990-05-20", idade: 36, genero: "F",
    alergias: ["dipirona"], comorbidades: ["HAS"], peso: 70, altura: 165, tipoSanguineo: "O+",
  });
});
