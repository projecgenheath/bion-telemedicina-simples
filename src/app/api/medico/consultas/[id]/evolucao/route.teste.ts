/**
 * GET evolução: sem vínculo pago, medicamentos em uso e o perfil clínico
 * (alergias, comorbidades, peso, altura, tipo sanguíneo, nascimento, idade,
 * gênero) saem vazios; só o nome permanece. Com vínculo, os dados passam.
 * Rodar: bun --conditions=react-server test "./src/app/api/medico/consultas/[id]/evolucao/route.teste.ts"
 */
import { beforeEach, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

let vinculo = false;
mock.module("@/lib/server/auth", () => ({
  exigirPapel: async () => ({ id: "m1", nome: "Dra", email: "d@x.com", role: "MEDICO" }),
  registrarAudit: async () => ({ id: "a1" }),
}));
mock.module("@/lib/server/medico-ativo", () => ({ recusarMedicoInativo: async () => null, medicoEstaAtivo: async () => true }));
mock.module("@/lib/server/vinculo-pago", () => ({ medicoTemVinculoPago: async () => vinculo }));

const inicio = new Date("2020-01-15T00:00:00Z");
const nasc = new Date("1990-05-20T00:00:00Z");
const perfil = {
  dataNascimento: nasc,
  idade: 36,
  genero: "F",
  alergias: JSON.stringify(["dipirona"]),
  comorbidades: JSON.stringify(["HAS"]),
  peso: 70,
  altura: 165,
  tipoSanguineo: "O+",
};
const meds = [{
  id: "mu1", nome: "Losartana", dose: "50mg", via: "oral", posologia: "{}", usoContinuo: true,
  controlado: false, origem: "paciente", inicio, fim: null,
}];
const takes: Record<string, number | undefined> = {};
(globalThis as unknown as { prisma: unknown }).prisma = {
  consulta: {
    findFirst: async () => ({ id: "c1", medicoId: "m1", pacienteId: "p1", status: "confirmada", dataInicio: inicio, tipoAtendimento: "consulta", consultaOrigemId: null }),
    findMany: async () => [],
  },
  evolucao: { findUnique: async () => null },
  user: { findUnique: async () => ({ id: "p1", nome: "Ana", perfilPaciente: perfil }) },
  medicao: { findMany: async () => [] },
  exameLaboratorial: { findMany: async () => [] },
  documento: { findMany: async () => [] },
  medicamentoEmUso: {
    findMany: async (q: { take?: number }) => {
      takes.medicamentos = q.take;
      return q.take === 0 ? [] : meds;
    },
  },
  pedidoMedicao: { findMany: async () => [] },
  anamnese: { findUnique: async () => null },
};
const { GET } = await import("./route");
const chamar = () => GET({} as NextRequest, { params: Promise.resolve({ id: "c1" }) });

beforeEach(() => {
  vinculo = false;
  delete takes.medicamentos;
});

test("sem vínculo pago: medicamentos vazios e perfil só com o nome", async () => {
  const r = await chamar();
  expect(r.status).toBe(200);
  const j = (await r.json()) as {
    paciente: Record<string, unknown>;
    medicamentosEmUso: unknown[];
  };
  expect(takes.medicamentos).toBe(0);
  expect(j.medicamentosEmUso).toEqual([]);
  expect(j.paciente).toEqual({
    id: "p1",
    nome: "Ana",
    dataNascimento: null,
    idade: null,
    genero: "",
    alergias: [],
    comorbidades: [],
    peso: null,
    altura: null,
    tipoSanguineo: "",
  });
  expect(Object.keys(j.paciente).sort()).toEqual([
    "alergias", "altura", "comorbidades", "dataNascimento", "genero", "id", "idade", "nome", "peso", "tipoSanguineo",
  ].sort());
});

test("com vínculo pago: medicamentos e perfil clínico passam", async () => {
  vinculo = true;
  const j = (await (await chamar()).json()) as {
    paciente: Record<string, unknown>;
    medicamentosEmUso: { nome: string }[];
  };
  expect(takes.medicamentos).toBeUndefined();
  expect(j.medicamentosEmUso).toEqual([{ ...meds[0], posologia: {}, inicio: inicio.toISOString(), fim: null }]);
  expect(j.paciente).toEqual({
    id: "p1",
    nome: "Ana",
    dataNascimento: "1990-05-20",
    idade: 36,
    genero: "F",
    alergias: ["dipirona"],
    comorbidades: ["HAS"],
    peso: 70,
    altura: 165,
    tipoSanguineo: "O+",
  });
});
