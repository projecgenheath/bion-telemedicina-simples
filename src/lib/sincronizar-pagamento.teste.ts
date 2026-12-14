/** Quem a tela de consultas precisa reconsultar depois do cartão. Rodar: bun test ./src/lib/sincronizar-pagamento.teste.ts */
import { describe, expect, test } from "bun:test";
import { consultasAguardandoPagamento, statusDeConsultaPaga } from "./sincronizar-pagamento";

describe("consultas aguardando pagamento", () => {
  test("só as que a tela ainda trata como não pagas", () => {
    expect(
      consultasAguardandoPagamento([
        { id: "a", status: "em_espera", pago: false },
        { id: "b", status: "confirmada", pago: true },
        { id: "c", status: "confirmada", pago: false },
        { id: "d", status: "cancelada", pago: false },
        { id: "e", status: "falta_paciente", pago: false },
        { id: "f", status: "pendente_anamnese", pago: false },
      ]),
    ).toEqual(["a", "c", "f"]);
  });

  test("lista vazia", () => {
    expect(consultasAguardandoPagamento([])).toEqual([]);
  });
});

describe("status vindo do servidor", () => {
  test("aceita os status da consulta e recusa o resto", () => {
    expect(statusDeConsultaPaga("confirmada")).toBe("confirmada");
    expect(statusDeConsultaPaga("em_espera")).toBe("em_espera");
    expect(statusDeConsultaPaga("pago")).toBeNull();
    expect(statusDeConsultaPaga("")).toBeNull();
  });
});
