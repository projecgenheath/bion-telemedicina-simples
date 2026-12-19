import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { origemDoLinkRedefinicao, tokenHashValido, urlLinkRedefinicao } from "./link-redefinicao";
import { emailRedefinirSenha } from "@/lib/email/redefinir-senha";

describe("link de redefinição de senha", () => {
  test("mantém o endereço em que a pessoa pediu, nos três endereços do app", () => {
    for (const o of ["https://bionsaude.app", "https://www.bionsaude.app", "https://bion-telemedicina-simples.vercel.app"]) {
      expect(origemDoLinkRedefinicao(o)).toBe(o);
      expect(urlLinkRedefinicao(o, "abc123")).toBe(`${o}/redefinir-senha/link?token_hash=abc123&tipo=recovery`);
    }
  });
  test("localhost em desenvolvimento fica; outro Host cai em bionsaude.app", () => {
    expect(origemDoLinkRedefinicao("http://localhost:3000")).toBe("http://localhost:3000");
    expect(origemDoLinkRedefinicao("https://site-malicioso.example")).toBe("https://bionsaude.app");
    expect(origemDoLinkRedefinicao("http://bionsaude.app")).toBe("https://bionsaude.app");
    expect(origemDoLinkRedefinicao(null)).toBe("https://bionsaude.app");
  });
  test("token_hash só com formato seguro", () => {
    expect(tokenHashValido("0123456789abcdef0123")).toBe(true);
    expect(tokenHashValido("curto")).toBe(false);
    expect(tokenHashValido("0123456789abcdef<script>")).toBe(false);
    expect(tokenHashValido(null)).toBe(false);
  });
  test("o pedido não usa mais o e-mail PKCE do Supabase e o link vai pelo SMTP", () => {
    const s = readFileSync("src/app/api/auth/redefinir-senha/route.ts", "utf8");
    expect(s).not.toContain("auth.resetPasswordForEmail");
    expect(s).toContain('generateLink({ type: "recovery", email })');
    expect(s).toContain("urlLinkRedefinicao(req.nextUrl.origin, tokenHash)");
  });
  test("a página do link não confere o token no GET; só o POST do botão confere", () => {
    const pagina = readFileSync("src/app/(bion)/redefinir-senha/link/page.tsx", "utf8");
    expect(pagina).not.toContain("verifyOtp");
    const abrir = readFileSync("src/app/api/auth/redefinir-senha/abrir/route.ts", "utf8");
    expect(abrir).toContain('verifyOtp({ type: "recovery", token_hash: tokenHash })');
    expect(abrir).toContain("COOKIE_RECUPERACAO");
    expect(abrir).not.toContain("exchangeCodeForSession");
  });
  test("e-mail leva o link do app e não o verify do Supabase", () => {
    const link = urlLinkRedefinicao("https://www.bionsaude.app", "0123456789abcdef");
    const e = emailRedefinirSenha("medico@example.com", link);
    expect(e.html).toContain("https://www.bionsaude.app/redefinir-senha/link?token_hash=0123456789abcdef&amp;tipo=recovery");
    expect(e.html).not.toContain("/auth/v1/verify");
    expect(e.texto).toContain(link);
  });
});
