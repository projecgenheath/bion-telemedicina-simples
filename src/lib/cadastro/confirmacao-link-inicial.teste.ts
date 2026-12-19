import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { mensagemErroLogin } from "./google";

describe("link de confirmação de cadastro que cai na página inicial", () => {
  test("a página inicial não trata mais o código como redefinição de senha", () => {
    const s = readFileSync("src/components/bion/acesso/RetornoLinkAntigo.tsx", "utf8");
    expect(s).toContain("/auth/callback?tipo=confirmacao&code=");
    expect(s).not.toContain("tipo=recovery");
    expect(s).toContain("/entrar?erro=link-email");
    expect(s).not.toContain("redefinir-expirado");
  });
  test("o callback com tipo=confirmacao não mostra o aviso de redefinição", () => {
    const s = readFileSync("src/app/auth/callback/route.ts", "utf8");
    expect(s).toContain('"confirmar-entrar-com-senha"');
  });
  test("mensagens novas não falam que o link de redefinição expirou", () => {
    for (const c of ["confirmar-entrar-com-senha", "link-email"]) {
      const m = mensagemErroLogin(c);
      expect(m).toBeTruthy();
      expect(m).not.toContain("link de redefinição expirou");
    }
    expect(mensagemErroLogin("redefinir-expirado")).toContain("link de redefinição expirou");
  });
});
