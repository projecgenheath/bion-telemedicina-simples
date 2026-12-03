/**
 * Histórico do médico: só consulta paga e não cancelada. Renovação paga sozinha
 * NÃO abre o histórico (até nova confirmação).
 * Rodar: bun --conditions=react-server test ./src/lib/server/vinculo-historico-sem-renovacao.teste.ts
 */
import { describe, expect, test } from "bun:test";
import { CONSULTA_ABRE_HISTORICO, consultaAbreHistorico } from "@/lib/vinculo-medico-paciente-logica";

const consultas: Record<string, unknown>[] = [];
let ultimoFiltro: Record<string, unknown> | null = null;
(globalThis as unknown as { prisma: unknown }).prisma = {
  consulta: {
    findMany: async (q: { where: Record<string, unknown> }) => ((ultimoFiltro = q.where), consultas),
    findFirst: async (q: { where: Record<string, unknown> }) => ((ultimoFiltro = q.where), consultas[0] ?? null),
  },
  pedidoRenovacao: {
    findMany: async () => {
      throw new Error("pedidoRenovacao não deve entrar no critério de histórico");
    },
    findFirst: async () => {
      throw new Error("pedidoRenovacao não deve entrar no critério de histórico");
    },
  },
};

const { idsPacientesVinculados, medicoVinculadoAoPaciente } = await import("./vinculo-medico-paciente");
const { whereArquivosVisiveis } = await import("./arquivos-acesso");

describe("cláusula única", () => {
  test("CONSULTA_ABRE_HISTORICO = paga e não cancelada, sem renovação", () => {
    expect(CONSULTA_ABRE_HISTORICO).toEqual({ pago: true, status: { not: "cancelada" } });
    expect(consultaAbreHistorico({ pago: true, status: "confirmada" })).toBe(true);
    expect(consultaAbreHistorico({ pago: true, status: "cancelada" })).toBe(false);
  });
  test("whereArquivosVisiveis do médico usa a mesma cláusula e não inclui renovação", () => {
    const w = JSON.stringify(whereArquivosVisiveis({ id: "m1", role: "MEDICO" }));
    expect(w).toContain('"pago":true');
    expect(w).toContain('"not":"cancelada"');
    expect(w).not.toContain("pedidosRenovacao");
    expect(w).not.toContain("pedidoRenovacao");
  });
});

describe("consultas ao banco", () => {
  test("consulta paga não cancelada abre o histórico", async () => {
    consultas.splice(0, consultas.length, { pacienteId: "p1" });
    expect(await idsPacientesVinculados("m1")).toEqual(["p1"]);
    expect(ultimoFiltro).toEqual({ medicoId: "m1", pago: true, status: { not: "cancelada" } });
    expect(await medicoVinculadoAoPaciente("m1", "p1")).toBe(true);
  });
  test("consulta paga cancelada NÃO abre o histórico", async () => {
    consultas.length = 0; // o filtro no servidor exclui cancelada; o mock devolve o que o where pediria
    expect(await medicoVinculadoAoPaciente("m1", "p1")).toBe(false);
    expect(ultimoFiltro).toEqual({ medicoId: "m1", pacienteId: "p1", pago: true, status: { not: "cancelada" } });
  });
  test("renovação paga sozinha NÃO abre o histórico (não consulta pedidoRenovacao)", async () => {
    consultas.length = 0;
    expect(await idsPacientesVinculados("m1")).toEqual([]);
    expect(await medicoVinculadoAoPaciente("m1", "p1")).toBe(false);
  });
});
