/** Rodar: bun test ./src/lib/stripe-checkout-hospedado.teste.ts */
import { expect, test } from "bun:test";
import { parametrosSessaoHospedada } from "./stripe-checkout-hospedado";
import { parametrosSessao, type EntradaSessao } from "./stripe-checkout-logica";

const entrada: EntradaSessao = {
  consultaId: "c1",
  pacienteId: "u1",
  pagamentoId: "p1",
  tipo: "consulta",
  expiraEmSeg: 1_800_000_000,
  valorCentavos: 15000,
  moeda: "brl",
  metodos: ["card"],
  descricao: "Teleconsulta",
  baseUrl: "https://bion.test",
  email: null,
  modo: "direta",
  connect: { contaMedico: "acct_1", taxaPlataformaCentavos: 2250 },
  descritorSufixo: null,
};

test("mesma cobrança do app (valor, 15%, metadata, prazo), só muda a página", () => {
  const app = parametrosSessao(entrada);
  const link = parametrosSessaoHospedada(entrada, { sucesso: "https://bion.test/c/t?pagamento=sucesso", cancelado: "https://bion.test/c/t?pagamento=cancelado" });
  for (const k of ["line_items", "payment_intent_data", "metadata", "client_reference_id", "expires_at", "mode"] as const) {
    expect(link[k]).toEqual(app[k]);
  }
  expect(link.payment_intent_data?.application_fee_amount).toBe(2250);
  expect(link.ui_mode).toBe("hosted_page");
  expect(link.success_url).toEndWith("?pagamento=sucesso");
  expect(link.cancel_url).toEndWith("?pagamento=cancelado");
  expect("return_url" in link || "redirect_on_completion" in link).toBe(false);
  expect("customer_email" in link).toBe(false);
});
