/**
 * Snapshot da comissão da BION no Pagamento (taxa 10% → 15% em 22/12/2026).
 * Rodar: bun --conditions=react-server test ./src/lib/server/snapshot-comissao-bion.teste.ts
 */
import { describe, expect, test } from "bun:test";
import {
  COMISSAO_APP_PCT,
  comissaoPctDoPagamento,
  liquidoComReembolso,
  liquidoDaConsulta,
  snapshotComissaoVigente,
  taxaPlataformaConnectCentavos,
} from "./financeiro";
import { ajustesNovos, itemDaConsulta, itemDaRenovacao, type CandidatoConsulta } from "./repasse";

const antigo = { comissaoBionPct: 10, comissaoBionCentavos: 1000 }; // pago antes da virada
const novo = { comissaoBionPct: 15, comissaoBionCentavos: 1500 }; // pago depois da virada

const consulta = (snap: Record<string, unknown> | null, reembolsos: { valorCentavos: number }[] = []): CandidatoConsulta =>
  ({
    id: "c1", dataInicio: new Date("2026-12-20T10:00:00-03:00"), status: "concluida", valor: 100, pago: true,
    pagamento: {
      status: "confirmado", taxaGatewayCentavos: 0, ...(snap ?? {}),
      reembolsos: reembolsos.map((r, i) => ({ id: "r" + i, status: "aprovado", efetivoEm: new Date("2026-12-20T12:00:00-03:00"), ...r })),
    },
  }) as unknown as CandidatoConsulta;

describe("taxa vigente e snapshot", () => {
  test("taxa vigente da BION é 15%", () => expect(COMISSAO_APP_PCT).toBe(15));
  test("snapshot gravado na confirmação usa 15%", () =>
    expect(snapshotComissaoVigente(150)).toEqual({ comissaoBionPct: 15, comissaoBionCentavos: 2250 }));
  test("snapshot com arredondamento igual ao da migração", () =>
    expect(snapshotComissaoVigente(99.99)).toEqual({ comissaoBionPct: 15, comissaoBionCentavos: 1500 }));
  test("sem snapshot vale a taxa vigente", () => {
    expect(comissaoPctDoPagamento(null)).toBe(15);
    expect(comissaoPctDoPagamento({ comissaoBionPct: null })).toBe(15);
  });
  test("snapshot 10% prevalece", () => expect(comissaoPctDoPagamento(antigo)).toBe(10));
});

describe("consulta paga ANTES da virada (snapshot 10%)", () => {
  test("ao concluir: 10% de taxa e 90% líquido", () =>
    expect(liquidoDaConsulta(10000, 0, antigo)).toEqual({ brutoCentavos: 10000, comissaoCentavos: 1000, taxaCentavos: 0, liquidoCentavos: 9000 }));
  test("taxa do cartão sai dos 90%", () =>
    expect(liquidoDaConsulta(10000, 399, antigo).liquidoCentavos).toBe(8601));
  test("reembolso parcial desconta 90% do reembolsado", () => {
    const l = liquidoComReembolso(10000, 0, 5000, antigo);
    expect([l.comissaoCentavos, l.reembolsosCentavos, l.liquidoCentavos]).toEqual([1000, 4500, 4500]);
  });
  test("item do repasse da consulta mantém 90%", () => {
    const i = itemDaConsulta(consulta(antigo));
    expect([i.comissaoCentavos, i.liquidoCentavos]).toEqual([1000, 9000]);
  });
  test("item do repasse com reembolso parcial mantém 90%", () => {
    const i = itemDaConsulta(consulta(antigo, [{ valorCentavos: 5000 }]));
    expect([i.comissaoCentavos, i.reembolsosCentavos, i.liquidoCentavos]).toEqual([1000, 4500, 4500]);
  });
  test("renovação paga antes da virada mantém 90%", () => {
    const i = itemDaRenovacao({ id: "p1", status: "renovada", respondidoEm: new Date(), valorCentavos: 10000, reembolsos: [], ...antigo });
    expect([i.comissaoCentavos, i.liquidoCentavos]).toEqual([1000, 9000]);
  });
  test("ajuste de reembolso depois do fechamento desconta 90%", () => {
    const fechado = new Date("2026-12-20T23:30:00-03:00");
    const a = ajustesNovos({
      reembolsos: [{ id: "r1", valorCentavos: 5000, efetivoEm: new Date("2026-12-21T10:00:00-03:00"), consultaId: "c1", remarcacaoId: null, pedidoRenovacaoId: null, comissaoBionPct: 10 }],
      itens: new Map([["consulta:c1", { chave: "consulta:c1", criadoEm: fechado, liquidoCentavos: 9000 }]]),
      jaAjustado: new Map(),
    });
    expect(a.map((x) => x.valorCentavos)).toEqual([4500]);
  });
  test("application fee legada do Connect usa o snapshot", () =>
    expect(taxaPlataformaConnectCentavos({ tipo: "consulta", valorCentavos: 10000 }, antigo)).toBe(1000));
});

describe("consulta NOVA (snapshot 15% ou sem snapshot)", () => {
  test("ao concluir: 15% de taxa e 85% líquido", () => {
    expect(liquidoDaConsulta(10000, 0, novo)).toEqual({ brutoCentavos: 10000, comissaoCentavos: 1500, taxaCentavos: 0, liquidoCentavos: 8500 });
    expect(liquidoDaConsulta(10000, 0)).toEqual({ brutoCentavos: 10000, comissaoCentavos: 1500, taxaCentavos: 0, liquidoCentavos: 8500 });
  });
  test("taxa do cartão sai dos 85%", () =>
    expect(liquidoDaConsulta(10000, 399, novo).liquidoCentavos).toBe(8101));
  test("reembolso parcial desconta 85% do reembolsado", () => {
    const l = liquidoComReembolso(10000, 0, 5000, novo);
    expect([l.comissaoCentavos, l.reembolsosCentavos, l.liquidoCentavos]).toEqual([1500, 4250, 4250]);
    const s = liquidoComReembolso(10000, 0, 5000);
    expect([s.reembolsosCentavos, s.liquidoCentavos]).toEqual([4250, 4250]);
  });
  test("item do repasse da consulta nova usa 85%", () => {
    const i = itemDaConsulta(consulta(novo));
    expect([i.comissaoCentavos, i.liquidoCentavos]).toEqual([1500, 8500]);
    const j = itemDaConsulta(consulta(null));
    expect([j.comissaoCentavos, j.liquidoCentavos]).toEqual([1500, 8500]);
  });
  test("renovação paga nova usa 85%", () => {
    const ren = itemDaRenovacao({ id: "p1", status: "renovada", respondidoEm: new Date(), valorCentavos: 10000, reembolsos: [], ...novo });
    expect([ren.comissaoCentavos, ren.liquidoCentavos]).toEqual([1500, 8500]);
  });
  test("retorno pago novo usa 85%", () => {
    const ret = itemDaConsulta({ ...consulta(novo), tipoAtendimento: "retorno" } as CandidatoConsulta);
    expect(ret.liquidoCentavos).toBe(8500);
  });
  test("ajuste de reembolso novo depois do fechamento desconta 85%", () => {
    const fechado = new Date("2026-12-22T23:30:00-03:00");
    const a = ajustesNovos({
      reembolsos: [{ id: "r1", valorCentavos: 5000, efetivoEm: new Date("2026-12-23T10:00:00-03:00"), consultaId: "c1", remarcacaoId: null, pedidoRenovacaoId: null, comissaoBionPct: 15 }],
      itens: new Map([["consulta:c1", { chave: "consulta:c1", criadoEm: fechado, liquidoCentavos: 8500 }]]),
      jaAjustado: new Map(),
    });
    expect(a.map((x) => x.valorCentavos)).toEqual([4250]);
  });
  test("application fee legada do Connect nova é 15%", () =>
    expect(taxaPlataformaConnectCentavos({ tipo: "consulta", valorCentavos: 10000 })).toBe(1500));
});
