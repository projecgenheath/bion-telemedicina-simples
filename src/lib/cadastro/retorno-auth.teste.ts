import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { origemDoRetornoAuth, urlRetornoAuth } from "./retorno-auth";

describe("link de confirmação do e-mail", () => {
  test("site https público entra no link", () => {
    expect(urlRetornoAuth("https://bionsaude.app", null)).toBe(
      "https://bionsaude.app/auth/callback",
    );
  });
  test("localhost e null caem na URL pública", () => {
    expect(origemDoRetornoAuth("http://localhost:3000", null)).toBe("https://bionsaude.app");
    expect(origemDoRetornoAuth("https://null", "http://localhost:3000")).toBe("https://bionsaude.app");
    expect(origemDoRetornoAuth("http://localhost:3000", "https://bionsaude.app")).toBe(
      "https://bionsaude.app",
    );
  });
  test("paciente e médico não mandam o localhost do pedido no e-mail", () => {
    for (const arq of ["src/app/api/auth/registro/route.ts", "src/app/api/auth/registro-medico/route.ts"]) {
      const s = readFileSync(arq, "utf8");
      expect(s).toContain("urlRetornoAuth(req.nextUrl.origin, process.env.NEXT_PUBLIC_APP_URL)");
      expect(s).not.toContain("emailRedirectTo: `${req.nextUrl.origin}/auth/callback`");
    }
  });
});
