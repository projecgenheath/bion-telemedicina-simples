/**
 * Conta do médico inativa não atende nem emite: User.status OU PerfilMedico.status
 * diferente de "ativo" (pendente, suspenso, arquivado) recusa.
 * Rodar: bun --conditions=react-server test ./src/lib/server/medico-ativo.teste.ts
 */
import { describe, expect, test } from "bun:test";
import { ERRO_MEDICO_INDISPONIVEL } from "@/lib/anonimizar-medico-logica";

type Linha = { status: string; email: string; role: string; perfilMedico: { status: string } | null } | null;
let linha: Linha = null;
(globalThis as unknown as { prisma: unknown }).prisma = { user: { findUnique: async () => linha } };

const { medicoEstaAtivo, recusarMedicoInativo } = await import("./medico-ativo");
const base = { status: "ativo", email: "dra@x.com", role: "MEDICO", perfilMedico: { status: "ativo" } };

describe("medicoEstaAtivo", () => {
  test("usuário e perfil ativos passam", async () => {
    linha = base;
    expect(await medicoEstaAtivo("m1")).toBe(true);
    expect(await recusarMedicoInativo("m1")).toBeNull();
  });
  for (const perfil of ["pendente", "suspenso", "arquivado"]) {
    test(`perfil ${perfil} é recusado`, async () => {
      linha = { ...base, perfilMedico: { status: perfil } };
      expect(await medicoEstaAtivo("m1")).toBe(false);
    });
  }
  test("User.status inativo/suspenso é recusado", async () => {
    linha = { ...base, status: "suspenso" };
    expect(await medicoEstaAtivo("m1")).toBe(false);
    linha = { ...base, status: "inativo" };
    expect(await medicoEstaAtivo("m1")).toBe(false);
  });
  test("sem perfil, sem usuário, outro papel e e-mail anonimizado são recusados", async () => {
    linha = { ...base, perfilMedico: null };
    expect(await medicoEstaAtivo("m1")).toBe(false);
    linha = null;
    expect(await medicoEstaAtivo("m1")).toBe(false);
    linha = { ...base, role: "PACIENTE" };
    expect(await medicoEstaAtivo("m1")).toBe(false);
    linha = { ...base, email: "x@anon.bion.app" };
    expect(await medicoEstaAtivo("m1")).toBe(false);
  });
  test("recusarMedicoInativo responde 403 com a mensagem padrão", async () => {
    linha = { ...base, perfilMedico: { status: "pendente" } };
    const r = await recusarMedicoInativo("m1");
    expect(r?.status).toBe(403);
    const j = (await r!.json()) as { erro: string; codigo: string };
    expect(j.erro).toBe(ERRO_MEDICO_INDISPONIVEL);
    expect(j.codigo).toBe("medico_inativo");
  });
});
