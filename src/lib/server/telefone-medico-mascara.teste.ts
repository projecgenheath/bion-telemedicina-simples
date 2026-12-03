/**
 * Telefone do paciente visto pelo médico: só os 2 últimos dígitos, como o CPF
 * (***.***.***-XX). Paciente (próprio perfil) e o formato do admin não mudam.
 * Rodar: bun --conditions=react-server test ./src/lib/server/telefone-medico-mascara.teste.ts
 */
import { describe, expect, test } from "bun:test";
import { mascararTelefoneAdmin, mascararTelefoneMedico, pacienteWire, type UserComPerfilPaciente } from "./dados";

const paciente = {
  id: "p1", nome: "Ana", email: "ana@x.com", status: "ativo", createdAt: new Date("2026-01-01T00:00:00Z"),
  perfilPaciente: { cpf: "529.982.247-25", telefone: "(11) 91234-5678", dataNascimento: null, idade: 30, genero: "F", convenio: "" },
} as unknown as UserComPerfilPaciente;

describe("mascararTelefoneMedico", () => {
  test("celular formatado", () => expect(mascararTelefoneMedico("(11) 91234-5678")).toBe("(**) *****-**78"));
  test("só dígitos / fixo", () => {
    expect(mascararTelefoneMedico("11912345678")).toBe("(**) *****-**78");
    expect(mascararTelefoneMedico("1123456789")).toBe("(**) *****-**89");
  });
  test("vazio e curto", () => {
    expect(mascararTelefoneMedico("")).toBe("");
    expect(mascararTelefoneMedico("12")).toBe("***");
  });
});

describe("pacienteWire", () => {
  test("médico (mascarar): telefone e CPF só com os 2 finais", () => {
    const w = pacienteWire(paciente, { mascarar: true });
    expect(w.telefone).toBe("(**) *****-**78");
    expect(w.cpf).toBe("***.***.***-25");
    expect(w.telefone).not.toContain("91234");
  });
  test("sem opções (paciente vendo a si mesmo): telefone completo", () => {
    expect(pacienteWire(paciente).telefone).toBe("(11) 91234-5678");
  });
  test("admin: formato do admin, inalterado", () => {
    expect(pacienteWire(paciente, { admin: true }).telefone).toBe(mascararTelefoneAdmin("(11) 91234-5678"));
    expect(pacienteWire(paciente, { admin: true }).telefone).toBe("(**) *****-5678");
  });
});
