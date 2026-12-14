import { describe, expect, test } from "bun:test";
import { ERRO_FILA_EMAIL, erroFilaEmail } from "./fila-email";

describe("erroFilaEmail", () => {
  test("reconhece o code oficial do Supabase", () => {
    expect(erroFilaEmail({ code: "over_email_send_rate_limit", message: "email rate limit exceeded", status: 429 })).toBe(true);
  });

  test("reconhece status 429 mesmo sem code", () => {
    expect(erroFilaEmail({ status: 429 })).toBe(true);
  });

  test("reconhece a mensagem do provedor sem code nem status", () => {
    expect(erroFilaEmail({ message: "email rate limit exceeded" })).toBe(true);
  });

  test("sem erro não é fila cheia", () => {
    expect(erroFilaEmail(null)).toBe(false);
    expect(erroFilaEmail(undefined)).toBe(false);
    expect(erroFilaEmail({})).toBe(false);
  });

  test("outros erros do Auth não viram mensagem de fila", () => {
    expect(erroFilaEmail({ code: "user_already_exists", message: "User already registered", status: 400 })).toBe(false);
    expect(erroFilaEmail({ code: "weak_password", message: "Password should be at least 6 characters", status: 422 })).toBe(false);
  });

  test("mensagem orienta esperar e tentar de novo", () => {
    expect(ERRO_FILA_EMAIL).toContain("Aguarde alguns minutos e tente novamente");
  });
});
