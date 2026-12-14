import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { origemDoRetornoAuth, urlRetornoAuth } from "./retorno-auth";

describe("link de confirmação do e-mail", () => {
  test("site https público entra no link", () => {
    expect(urlRetornoAuth("https://bion-telemedicina-simples.vercel.app", null)).toBe(
      "https://bion-telemedicina-simples.vercel.app/auth/callback",
    );
  });
  test("localhost e null caem na URL pública", () => {
    expect(origemDoRetornoAuth("http://localhost:3000", null)).toBe("https://bion-telemedicina-simples.vercel.app");
    expect(origemDoRetornoAuth("https://null", "http://localhost:3000")).toBe("https://bion-telemedicina-simples.vercel.app");
    expect(origemDoRetornoAuth("http://localhost:3000", "https://bion-telemedicina-simples.vercel.app")).toBe(
      "https://bion-telemedicina-simples.vercel.app",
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
