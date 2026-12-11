import { describe, expect, test } from "bun:test";
import { configSmtpDeEnv } from "./config";
import { emailAprovacaoMedico } from "./aprovacao-medico";

describe("configSmtpDeEnv", () => {
  const completa = {
    BION_SMTP_HOST: "smtp.exemplo.com",
    BION_SMTP_USER: "no-reply@bion.app",
    BION_SMTP_PASS: "segredo",
  };

  test("sem host, usuário ou senha não há SMTP", () => {
    expect(configSmtpDeEnv({})).toBeNull();
    expect(configSmtpDeEnv({ BION_SMTP_HOST: "smtp.exemplo.com" })).toBeNull();
    expect(configSmtpDeEnv({ ...completa, BION_SMTP_PASS: "" })).toBeNull();
    expect(configSmtpDeEnv({ ...completa, BION_SMTP_HOST: "  " })).toBeNull();
  });

  test("porta padrão 587 sem TLS direto; 465 liga secure", () => {
    const c = configSmtpDeEnv(completa)!;
    expect(c.port).toBe(587);
    expect(c.secure).toBe(false);
    expect(configSmtpDeEnv({ ...completa, BION_SMTP_PORT: "465" })!.secure).toBe(true);
  });

  test("porta inválida cai no padrão", () => {
    expect(configSmtpDeEnv({ ...completa, BION_SMTP_PORT: "abc" })!.port).toBe(587);
    expect(configSmtpDeEnv({ ...completa, BION_SMTP_PORT: "0" })!.port).toBe(587);
  });

  test("remetente padrão usa o usuário; explícito é respeitado", () => {
    expect(configSmtpDeEnv(completa)!.from).toBe('"BION" <no-reply@bion.app>');
    expect(configSmtpDeEnv({ ...completa, BION_EMAIL_REMETENTE: "BION <oi@bion.app>" })!.from).toBe("BION <oi@bion.app>");
  });
});

describe("emailAprovacaoMedico", () => {
  const c = emailAprovacaoMedico("Celina Rodrigues Maia Santos", "https://bion-telemedicina-simples.vercel.app/");

  test("assunto anuncia aprovação", () => {
    expect(c.assunto.toLowerCase()).toContain("aprovado");
  });

  test("texto cobre os 4 pedidos: entrar, horários, preço, cadastro e foto", () => {
    expect(c.texto).toContain("Celina");
    expect(c.texto).toContain("aprovado");
    expect(c.texto).toContain("horários de atendimento");
    expect(c.texto).toContain("preço da sua consulta");
    expect(c.texto).toContain("Complete o cadastro");
    expect(c.texto).toContain("foto de perfil");
    expect(c.texto).toContain("https://bion-telemedicina-simples.vercel.app/entrar");
    expect(c.texto).toContain("https://bion-telemedicina-simples.vercel.app/medico");
  });

  test("html traz os mesmos pontos e escapa o nome", () => {
    expect(c.html).toContain("horários de atendimento");
    expect(c.html).toContain("foto de perfil");
    expect(c.html).toContain("/videos/email/tutorial-medico-01-agenda.gif");
    expect(c.html).toContain("<img ");
    const malicioso = emailAprovacaoMedico('<script>alert("x")</script>', "https://bion.app");
    expect(malicioso.html).not.toContain("<script>");
    expect(malicioso.html).toContain("&lt;script&gt;");
  });

  test("nome vazio não quebra", () => {
    const v = emailAprovacaoMedico("   ", "https://bion.app");
    expect(v.texto).toContain("doutor(a)");
  });
});
