/**
 * Totais e retido do modelo "plataforma" vêm de agregação no banco (sem o corte
 * do take: 200) e a resposta do médico não traz nada de PIX.
 * Rodar: bun --conditions=react-server test ./src/app/api/medico/repasses/route.teste.ts
 */
import { expect, mock, test } from "bun:test";

process.env.BION_PAGAMENTO_RETIDO = "1";
mock.module("@/lib/server/auth", () => ({ exigirPapel: async () => ({ id: "m1", role: "MEDICO" }), exigirSessao: async () => ({ id: "m1", role: "MEDICO" }), registrarAudit: async () => ({ id: "a" }) }));

const chamadas: string[] = [];
const modelo = (nome: string) =>
  new Proxy(
    {},
    {
      get: (_t, metodo: string) => async (q?: { take?: number }) => {
        chamadas.push(`${nome}.${metodo}`);
        if (nome === "transferenciaMedico" && metodo === "aggregate")
          return { _sum: { brutoCentavos: 1_000_000, comissaoCentavos: 100_000, taxasCentavos: 30_000, multasCentavos: 0, liquidoCentavos: 870_000, descontoChargebackCentavos: 20_000 } };
        if (nome === "reembolso" && metodo === "aggregate") return { _sum: { stripeReversalValorCentavos: 50_000 } };
        if (metodo === "findMany") return q?.take === 0 ? [] : [];
        if (metodo === "aggregate" || metodo === "groupBy") return metodo === "aggregate" ? { _sum: {} } : [];
        return null;
      },
    },
  );
(globalThis as unknown as { prisma: unknown }).prisma = new Proxy({}, { get: (_t, n: string) => (n === "$transaction" ? undefined : modelo(n)) });
const { GET } = await import("./route");

test("totais vêm do aggregate do banco (não da soma das 200 linhas listadas)", async () => {
  const r = await GET();
  expect(r.status).toBe(200);
  const j = (await r.json()) as { modelo: string; totais: Record<string, number>; retido: { totalCentavos: number } };
  expect(j.modelo).toBe("plataforma");
  expect(j.totais.brutoCentavos).toBe(1_000_000);
  expect(j.totais.reembolsosCentavos).toBe(50_000);
  expect(j.totais.descontoChargebackCentavos).toBe(20_000);
  expect(j.totais.liquidoCentavos).toBe(870_000 - 50_000 - 20_000);
  expect(j.retido.totalCentavos).toBe(0);
  expect(chamadas).toContain("transferenciaMedico.aggregate");
  expect(chamadas).toContain("reembolso.aggregate");
});
test("sem PIX na resposta nem consulta a DadosRecebimentoMedico", async () => {
  const r = await GET();
  const texto = JSON.stringify(await r.json());
  expect(texto.toLowerCase()).not.toContain("pix");
  expect(chamadas.some((c) => c.startsWith("dadosRecebimentoMedico"))).toBe(false);
});
