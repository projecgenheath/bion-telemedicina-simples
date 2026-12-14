import { describe, expect, test } from "bun:test";
import { erroEhEmailNaoConfirmado } from "./login-confirmacao";

describe("e-mail ainda não confirmado", () => {
  test("código e mensagem do Supabase", () => {
    expect(erroEhEmailNaoConfirmado({ code: "email_not_confirmed", message: "Email not confirmed" })).toBe(true);
    expect(erroEhEmailNaoConfirmado({ message: "Email not confirmed" })).toBe(true);
  });
  test("senha errada não entra nessa mensagem", () => {
    expect(erroEhEmailNaoConfirmado({ code: "invalid_credentials", message: "Invalid login credentials" })).toBe(false);
    expect(erroEhEmailNaoConfirmado(null)).toBe(false);
  });
});
