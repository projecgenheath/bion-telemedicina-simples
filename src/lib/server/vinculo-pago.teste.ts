/**
 * Histórico do paciente só com vínculo PAGO (consulta com pago = true — inclusive
 * futura — ou renovação paga). Paciente e admin não mudam.
 * Rodar: bun --conditions=react-server test ./src/lib/server/vinculo-pago.teste.ts
 */
import { describe, expect, test } from "bun:test";

const consultas: Record<string, unknown>[] = [];
const renovacoes: Record<string, unknown>[] = [];
let ultimoFiltroConsulta: Record<string, unknown> | null = null;
(globalThis as unknown as { prisma: unknown }).prisma = {
  consulta: {
    findMany: async (q: { where: Record<string, unknown> }) => ((ultimoFiltroConsulta = q.where), consultas),
    findFirst: async (q: { where: Record<string, unknown> }) => ((ultimoFiltroConsulta = q.where), consultas[0] ?? null),
  },
  pedidoRenovacao: { findMany: async () => renovacoes, findFirst: async () => renovacoes[0] ?? null },
};

const { idsPacientesComVinculoPago, medicoTemVinculoPago, whereConsultaPagaDoMedico, wherePedidoRenovacaoPagoDoMedico, wherePacienteComVinculoPago } =
  await import("./vinculo-pago");
const { whereArquivosVisiveis } = await import("./arquivos-acesso");

describe("filtros", () => {
  test("consulta paga do médico: pago = true (futura paga entra; sem filtro de status)", () => {
    expect(whereConsultaPagaDoMedico("m1")).toEqual({ medicoId: "m1", pago: true });
  });
  test("renovação paga: pagamento confirmado e pedido válido (recusada/cancelada fora)", () => {
    const w = wherePedidoRenovacaoPagoDoMedico("m1") as { status: { in: string[] }; pagamento: { status: string } };
    expect(w.pagamento.status).toBe("confirmado");
    expect(w.status.in).toEqual(["pendente", "renovada", "chamada_marcada"]);
    expect(w.status.in).not.toContain("recusada");
  });
  test("paciente com vínculo pago = consulta paga OU renovação paga", () => {
    const w = wherePacienteComVinculoPago("m1") as { OR: unknown[] };
    expect(w.OR).toHaveLength(2);
  });
});

describe("whereArquivosVisiveis", () => {
  test("médico: exige vínculo pago (não mais qualquer consulta)", () => {
    const w = JSON.stringify(whereArquivosVisiveis({ id: "m1", role: "MEDICO" }));
    expect(w).toContain('"pago":true');
    expect(w).toContain("pedidosRenovacaoFeitos");
    expect(w).toContain('"usuarioId":"m1"');
  });
  test("paciente e admin inalterados", () => {
    expect(whereArquivosVisiveis({ id: "p1", role: "PACIENTE" })).toEqual({ OR: [{ usuarioId: "p1" }, { pacienteId: "p1" }] });
    expect(whereArquivosVisiveis({ id: "a1", role: "ADMIN" })).toEqual({});
  });
});

describe("consultas ao banco", () => {
  test("ids: une consultas pagas e renovações pagas, sem repetir", async () => {
    consultas.splice(0, consultas.length, { pacienteId: "p1" }, { pacienteId: "p2" });
    renovacoes.splice(0, renovacoes.length, { pacienteId: "p2" }, { pacienteId: "p3" });
    expect((await idsPacientesComVinculoPago("m1")).sort()).toEqual(["p1", "p2", "p3"]);
    expect(ultimoFiltroConsulta).toEqual({ medicoId: "m1", pago: true });
  });
  test("medicoTemVinculoPago: false sem consulta paga nem renovação paga", async () => {
    consultas.length = 0;
    renovacoes.length = 0;
    expect(await medicoTemVinculoPago("m1", "p1")).toBe(false);
  });
  test("medicoTemVinculoPago: só renovação paga (sem consulta) basta", async () => {
    consultas.length = 0;
    renovacoes.splice(0, renovacoes.length, { id: "r1" });
    expect(await medicoTemVinculoPago("m1", "p1")).toBe(true);
  });
});
