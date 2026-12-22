/**
 * Testes unitários do PR 3 de Captadores:
 * - Validação do cadastro público (CPF, e-mail, senha, telefone, slug, PIX opcional)
 * - Transições de status no admin (aprovar, rejeitar, suspender, reativar)
 * - Bloqueio de captador não aprovado (validarPerfilCaptadorAprovado / exigirCaptadorAprovado)
 * - Ausência de palavras proibidas na tela pública /captador/cadastro
 *
 * Rodar: bun --conditions=react-server test ./src/lib/captadores-validacao.teste.ts
 */
import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  normalizarSlugCaptador,
  proximoStatusAdminCaptador,
  validarCadastroCaptador,
} from "./captadores-validacao";

const CPF_VALIDO = "52998224725"; // CPF válido matematicamente (fictício de teste)

const BASE_VALIDA = {
  nome: "Maria da Silva",
  email: "maria.captadora@exemplo.com",
  senha: "SenhaForte123",
  cpf: CPF_VALIDO,
  telefoneContato: "(62) 99123-4567",
  slug: "maria-silva",
};

describe("validarCadastroCaptador", () => {
  test("aceita cadastro válido sem PIX", () => {
    const r = validarCadastroCaptador(BASE_VALIDA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.nome).toBe("Maria da Silva");
    expect(r.valor.email).toBe("maria.captadora@exemplo.com");
    expect(r.valor.cpfFormatado).toBe("529.982.247-25");
    expect(r.valor.cpfDigitos).toBe(CPF_VALIDO);
    expect(r.valor.telefoneContato).toBe("(62) 99123-4567");
    expect(r.valor.slug).toBe("maria-silva");
    expect(r.valor.tipoChavePix).toBeNull();
    expect(r.valor.chavePix).toBeNull();
  });

  test("gera slug automaticamente a partir do nome quando omitido", () => {
    const r = validarCadastroCaptador({ ...BASE_VALIDA, nome: "João Pedro Ávila", slug: "" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.slug).toBe("joao-pedro-avila");
  });

  test("normaliza slug com acentos e maiúsculas", () => {
    expect(normalizarSlugCaptador("  Clínica_José--10  ")).toBe("clinica-jose-10");
  });

  test("rejeita CPF com dígito verificador inválido", () => {
    const r = validarCadastroCaptador({ ...BASE_VALIDA, cpf: "529.982.247-00" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.campo).toBe("cpf");
  });

  test("rejeita CPF vazio ou com dígitos repetidos", () => {
    const r1 = validarCadastroCaptador({ ...BASE_VALIDA, cpf: "" });
    const r2 = validarCadastroCaptador({ ...BASE_VALIDA, cpf: "111.111.111-11" });
    expect(r1.ok).toBe(false);
    expect(r2.ok).toBe(false);
  });

  test("rejeita senha fraca", () => {
    const r = validarCadastroCaptador({ ...BASE_VALIDA, senha: "apenasletras" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.campo).toBe("senha");
  });

  test("rejeita slug curto demais (< 3 chars)", () => {
    const r = validarCadastroCaptador({ ...BASE_VALIDA, slug: "ab" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.campo).toBe("slug");
  });

  test("valida PIX opcional: exige par tipo + chave e valida formato", () => {
    const semChave = validarCadastroCaptador({ ...BASE_VALIDA, tipoChavePix: "email", chavePix: "" });
    expect(semChave.ok).toBe(false);

    const semTipo = validarCadastroCaptador({ ...BASE_VALIDA, tipoChavePix: "", chavePix: "a@b.com" });
    expect(semTipo.ok).toBe(false);

    const emailInvalido = validarCadastroCaptador({
      ...BASE_VALIDA,
      tipoChavePix: "email",
      chavePix: "nao-e-email",
    });
    expect(emailInvalido.ok).toBe(false);

    const cpfPixOk = validarCadastroCaptador({
      ...BASE_VALIDA,
      tipoChavePix: "cpf",
      chavePix: CPF_VALIDO,
    });
    expect(cpfPixOk.ok).toBe(true);
    if (cpfPixOk.ok) {
      expect(cpfPixOk.valor.tipoChavePix).toBe("cpf");
      expect(cpfPixOk.valor.chavePix).toBe("529.982.247-25");
    }

    const aleatoriaOk = validarCadastroCaptador({
      ...BASE_VALIDA,
      tipoChavePix: "aleatoria",
      chavePix: "123e4567-e89b-12d3-a456-426614174000",
    });
    expect(aleatoriaOk.ok).toBe(true);
  });
});

describe("proximoStatusAdminCaptador (transições no admin)", () => {
  test("pendente → aprovado via aprovar", () => {
    const r = proximoStatusAdminCaptador("pendente", "aprovar");
    expect(r).toEqual({ ok: true, valor: { novoStatus: "aprovado", motivoStatus: null } });
  });

  test("pendente → rejeitado via rejeitar exige motivo", () => {
    expect(proximoStatusAdminCaptador("pendente", "rejeitar", "").ok).toBe(false);
    expect(proximoStatusAdminCaptador("pendente", "rejeitar", "curt").ok).toBe(false);
    const ok = proximoStatusAdminCaptador("pendente", "rejeitar", "Documentação incompleta");
    expect(ok).toEqual({
      ok: true,
      valor: { novoStatus: "rejeitado", motivoStatus: "Documentação incompleta" },
    });
  });

  test("aprovado → suspenso via suspender exige motivo", () => {
    expect(proximoStatusAdminCaptador("aprovado", "suspender", "").ok).toBe(false);
    const ok = proximoStatusAdminCaptador("aprovado", "suspender", "Descumprimento das diretrizes");
    expect(ok).toEqual({
      ok: true,
      valor: { novoStatus: "suspenso", motivoStatus: "Descumprimento das diretrizes" },
    });
  });

  test("suspenso ou rejeitado → aprovado via reativar", () => {
    expect(proximoStatusAdminCaptador("suspenso", "reativar")).toEqual({
      ok: true,
      valor: { novoStatus: "aprovado", motivoStatus: null },
    });
    expect(proximoStatusAdminCaptador("rejeitado", "reativar")).toEqual({
      ok: true,
      valor: { novoStatus: "aprovado", motivoStatus: null },
    });
  });

  test("bloqueia transições inválidas", () => {
    expect(proximoStatusAdminCaptador("aprovado", "aprovar").ok).toBe(false);
    expect(proximoStatusAdminCaptador("aprovado", "rejeitar", "motivo longo").ok).toBe(false);
    expect(proximoStatusAdminCaptador("pendente", "suspender", "motivo longo").ok).toBe(false);
    expect(proximoStatusAdminCaptador("pendente", "reativar").ok).toBe(false);
    expect(proximoStatusAdminCaptador("aprovado", "reativar").ok).toBe(false);
  });
});

describe("exigirCaptadorAprovado (bloqueio de captador não aprovado)", () => {
  let statusAtual = "pendente";

  mock.module("@/lib/server/auth", () => ({
    exigirPapel: async () => ({ id: "u-cap-1", nome: "Maria", email: "m@ex.com", role: "CAPTADOR" }),
  }));

  mock.module("@/lib/db", () => ({
    db: {
      perfilCaptador: {
        findUnique: async () => ({
          id: "pc-1",
          usuarioId: "u-cap-1",
          status: statusAtual,
          slug: "maria-silva",
          nomeExibicao: "Maria Silva",
          telefoneContato: "(62) 99123-4567",
          cpfCifrado: null,
          tipoChavePix: null,
          chavePix: null,
          motivoStatus: null,
          aprovadoEm: null,
          rejeitadoEm: null,
          suspensoEm: null,
          criadoEm: new Date(),
        }),
      },
    },
  }));

  test("bloqueia pendente, rejeitado e suspenso com HTTP 403 e libera aprovado", async () => {
    const { exigirCaptadorAprovado } = await import("./server/captador-acesso");

    for (const st of ["pendente", "rejeitado", "suspenso"] as const) {
      statusAtual = st;
      let statusErro: number | undefined;
      try {
        await exigirCaptadorAprovado();
      } catch (e) {
        statusErro = (e as { status?: number }).status;
      }
      expect(statusErro).toBe(403);
    }

    statusAtual = "aprovado";
    const ctx = await exigirCaptadorAprovado();
    expect(ctx.perfil.status).toBe("aprovado");
    expect(ctx.perfil.slug).toBe("maria-silva");
  });
});

describe("página pública /captador/cadastro sem palavras proibidas", () => {
  test("CadastroCaptador.tsx não contém receita, farmác, prescri ou medicament", () => {
    const raiz = join(import.meta.dir, "../..");
    const fonte = readFileSync(
      join(raiz, "src/components/bion/captador/CadastroCaptador.tsx"),
      "utf8",
    );
    expect(fonte).not.toMatch(/receita|farm[aá]c|prescri|medicament/i);
  });
});
