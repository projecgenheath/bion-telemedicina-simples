/**
 * Histórico do paciente só com vínculo PAGO (consulta com pago = true e status
 * diferente de cancelada — inclusive futura — ou renovação paga). Paciente e
 * admin não mudam.
 * Rodar: bun --conditions=react-server test ./src/lib/server/vinculo-pago.teste.ts
 */
import { describe, expect, test } from "bun:test";

const consultas: Record<string, unknown>[] = [];
const renovacoes: Record<string, unknown>[] = [];
let ultimoFiltroConsulta: Record<string, unknown> | null = null;

function casaConsulta(c: Record<string, unknown>, w: Record<string, unknown>) {
  if (w.medicoId && c.medicoId && c.medicoId !== w.medicoId) return false;
  if (w.pacienteId && c.pacienteId && c.pacienteId !== w.pacienteId) return false;
  if (w.pago === true && c.pago !== true) return false;
  const st = w.status as { not?: string } | undefined;
  if (st?.not && c.status === st.not) return false;
  return true;
}

(globalThis as unknown as { prisma: unknown }).prisma = {
  consulta: {
    findMany: async (q: { where: Record<string, unknown> }) => {
      ultimoFiltroConsulta = q.where;
      return consultas.filter((c) => casaConsulta(c, q.where));
    },
    findFirst: async (q: { where: Record<string, unknown> }) => {
      ultimoFiltroConsulta = q.where;
      return consultas.find((c) => casaConsulta(c, q.where)) ?? null;
    },
  },
  pedidoRenovacao: { findMany: async () => renovacoes, findFirst: async () => renovacoes[0] ?? null },
};

const { idsPacientesComVinculoPago, medicoTemVinculoPago, whereConsultaPagaDoMedico, wherePedidoRenovacaoPagoDoMedico, wherePacienteComVinculoPago } =
  await import("./vinculo-pago");
const { whereArquivosVisiveis } = await import("./arquivos-acesso");

describe("filtros", () => {
  test("consulta paga do médico: pago = true e status ≠ cancelada (futura paga entra)", () => {
    expect(whereConsultaPagaDoMedico("m1")).toEqual({ medicoId: "m1", pago: true, status: { not: "cancelada" } });
  });
  test("renovação paga: pagamento confirmado e pedido válido (recusada/cancelada fora)", () => {
    const w = wherePedidoRenovacaoPagoDoMedico("m1") as { status: { in: string[] }; pagamento: { status: string } };
    expect(w.pagamento.status).toBe("confirmado");
    expect(w.status.in).toEqual(["pendente", "renovada", "chamada_marcada"]);
    expect(w.status.in).not.toContain("recusada");
  });
  test("paciente com vínculo pago = consulta paga não cancelada OU renovação paga", () => {
    const w = wherePacienteComVinculoPago("m1") as { OR: unknown[] };
    expect(w.OR).toHaveLength(2);
    expect(JSON.stringify(w)).toContain('"not":"cancelada"');
  });
});

describe("whereArquivosVisiveis", () => {
  test("médico: exige vínculo pago (não mais qualquer consulta)", () => {
    const w = JSON.stringify(whereArquivosVisiveis({ id: "m1", role: "MEDICO" }));
    expect(w).toContain('"pago":true');
    expect(w).toContain('"not":"cancelada"');
    expect(w).toContain("pedidosRenovacaoFeitos");
    expect(w).toContain('"usuarioId":"m1"');
  });
  test("paciente e admin inalterados", () => {
    expect(whereArquivosVisiveis({ id: "p1", role: "PACIENTE" })).toEqual({ OR: [{ usuarioId: "p1" }, { pacienteId: "p1" }] });
    expect(whereArquivosVisiveis({ id: "a1", role: "ADMIN" })).toEqual({});
  });
});

describe("consultas ao banco", () => {
  test("ids: une consultas pagas não canceladas e renovações pagas, sem repetir", async () => {
    consultas.splice(0, consultas.length, { pacienteId: "p1", pago: true, status: "confirmada" }, { pacienteId: "p2", pago: true, status: "confirmada" });
    renovacoes.splice(0, renovacoes.length, { pacienteId: "p2" }, { pacienteId: "p3" });
    expect((await idsPacientesComVinculoPago("m1")).sort()).toEqual(["p1", "p2", "p3"]);
    expect(ultimoFiltroConsulta).toEqual({ medicoId: "m1", pago: true, status: { not: "cancelada" } });
  });
  test("consulta paga e depois cancelada NÃO abre o histórico", async () => {
    consultas.splice(0, consultas.length, { pacienteId: "p1", pago: true, status: "cancelada" });
    renovacoes.length = 0;
    expect(await idsPacientesComVinculoPago("m1")).toEqual([]);
    expect(await medicoTemVinculoPago("m1", "p1")).toBe(false);
  });
  test("consulta paga não cancelada abre o histórico (também futura)", async () => {
    consultas.splice(0, consultas.length, { pacienteId: "p1", pago: true, status: "confirmada" });
    renovacoes.length = 0;
    expect(await medicoTemVinculoPago("m1", "p1")).toBe(true);
    expect(await idsPacientesComVinculoPago("m1")).toEqual(["p1"]);
  });
  test("medicoTemVinculoPago: false sem consulta paga nem renovação paga", async () => {
    consultas.length = 0;
    renovacoes.length = 0;
    expect(await medicoTemVinculoPago("m1", "p1")).toBe(false);
  });
  test("renovação paga continua abrindo o histórico (mesmo sem consulta, ou só com consulta cancelada)", async () => {
    consultas.splice(0, consultas.length, { pacienteId: "p1", pago: true, status: "cancelada" });
    renovacoes.splice(0, renovacoes.length, { id: "r1", pacienteId: "p1" });
    expect(await medicoTemVinculoPago("m1", "p1")).toBe(true);
    consultas.length = 0;
    expect(await medicoTemVinculoPago("m1", "p1")).toBe(true);
    expect((await idsPacientesComVinculoPago("m1")).sort()).toEqual(["p1"]);
  });
});
