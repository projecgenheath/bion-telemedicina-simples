/**
 * Captadores (PR 2) — constantes e regras puras do modelo.
 * Rodar: bun test ./src/lib/captadores-modelo.teste.ts
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  COMISSAO_CAPTADOR_BPS,
  MAX_TENTATIVAS_ACESSO_PACIENTE,
  PAPEL_CAPTADOR,
  STATUS_COMISSAO_CAPTADOR,
  STATUS_PERFIL_CAPTADOR,
  STATUS_REPASSE_CAPTADOR,
  STATUS_VINCULO_CAPTADOR,
  calcularExpiracaoVinculo,
  captadorPodeAgendar,
  comissaoCaptadorCentavos,
  slugCaptadorDoNome,
  slugCaptadorValido,
  transicaoComissaoPermitida,
  transicaoVinculoPermitida,
  vinculoVigente,
} from "./captadores-modelo";

const RAIZ = join(import.meta.dir, "..", "..");
const MIGRATION = readFileSync(
  join(RAIZ, "prisma", "migrations", "20261222030000_captadores_base_rls", "migration.sql"),
  "utf8",
);
const TABELAS = [
  "PerfilCaptador",
  "PacienteSemConta",
  "VinculoCaptadorPaciente",
  "RepasseCaptador",
  "ComissaoCaptador",
  "SessaoPacienteCpf",
  "TentativaAcessoPaciente",
];

describe("papel e status", () => {
  test("papel CAPTADOR", () => {
    expect(PAPEL_CAPTADOR).toBe("CAPTADOR");
  });
  test("listas de status batem com os CHECK da migration", () => {
    const casos: [string, readonly string[]][] = [
      ["PerfilCaptador_status_check", STATUS_PERFIL_CAPTADOR],
      ["VinculoCaptadorPaciente_status_check", STATUS_VINCULO_CAPTADOR],
      ["ComissaoCaptador_status_check", STATUS_COMISSAO_CAPTADOR],
      ["RepasseCaptador_status_check", STATUS_REPASSE_CAPTADOR],
    ];
    for (const [nome, lista] of casos) {
      const m = MIGRATION.match(new RegExp('ADD CONSTRAINT "' + nome + '"\\s+CHECK \\("status" IN \\(([^)]*)\\)\\)'));
      expect(m, nome).not.toBeNull();
      const doSql = [...m![1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
      expect(doSql).toEqual([...lista]);
    }
  });
  test("só captador aprovado agenda", () => {
    expect(captadorPodeAgendar("aprovado")).toBe(true);
    for (const s of ["pendente", "rejeitado", "suspenso", ""]) expect(captadorPodeAgendar(s)).toBe(false);
  });
  test("trava de 5 erros", () => {
    expect(MAX_TENTATIVAS_ACESSO_PACIENTE).toBe(5);
  });
});

describe("slug", () => {
  test("gera slug a partir do nome", () => {
    expect(slugCaptadorDoNome("João da Silva")).toBe("joao-da-silva");
    expect(slugCaptadorValido(slugCaptadorDoNome("João da Silva"))).toBe(true);
  });
  test("rejeita maiúsculas, espaços e bordas com hífen", () => {
    for (const s of ["Maiusculo", "com espaco", "-abc", "abc-", "ab", "", 42, null]) {
      expect(slugCaptadorValido(s)).toBe(false);
    }
    expect(slugCaptadorValido("captador-um")).toBe(true);
  });
});

describe("comissão do captador (7,5%)", () => {
  test("750 bps", () => {
    expect(COMISSAO_CAPTADOR_BPS).toBe(750);
  });
  test("7,5% de R$ 100,00 = R$ 7,50", () => {
    expect(comissaoCaptadorCentavos(10000)).toBe(750);
  });
  test("equivale a 7,5% do valor bruto (diferença de no máximo 1 centavo para metade dos 15% da BION)", () => {
    for (const base of [4990, 8000, 12345, 15000, 25000]) {
      expect(comissaoCaptadorCentavos(base)).toBe(Math.round((base * 7.5) / 100));
      const metadeBion = Math.round(Math.round((base * 15) / 100) / 2);
      expect(Math.abs(comissaoCaptadorCentavos(base) - metadeBion)).toBeLessThanOrEqual(1);
    }
  });
  test("arredonda para centavo inteiro", () => {
    expect(comissaoCaptadorCentavos(4990)).toBe(374); // 374,25 → 374
    expect(comissaoCaptadorCentavos(3333)).toBe(250); // 249,975 → 250
    expect(comissaoCaptadorCentavos(0)).toBe(0);
  });
  test("recusa base ou percentual inválidos", () => {
    expect(() => comissaoCaptadorCentavos(-1)).toThrow();
    expect(() => comissaoCaptadorCentavos(Number.NaN)).toThrow();
    expect(() => comissaoCaptadorCentavos(1000, 10001)).toThrow();
  });
  test("transições da comissão", () => {
    expect(transicaoComissaoPermitida("prevista", "confirmada")).toBe(true);
    expect(transicaoComissaoPermitida("confirmada", "paga")).toBe(true);
    expect(transicaoComissaoPermitida("paga", "estornada")).toBe(true);
    expect(transicaoComissaoPermitida("prevista", "paga")).toBe(false);
    expect(transicaoComissaoPermitida("estornada", "confirmada")).toBe(false);
  });
});

describe("vínculo de 12 meses", () => {
  test("transições", () => {
    expect(transicaoVinculoPermitida("reservado", "ativo")).toBe(true);
    expect(transicaoVinculoPermitida("reservado", "cancelado")).toBe(true);
    expect(transicaoVinculoPermitida("ativo", "expirado")).toBe(true);
    expect(transicaoVinculoPermitida("ativo", "cancelado")).toBe(true);
    expect(transicaoVinculoPermitida("reservado", "expirado")).toBe(false);
    expect(transicaoVinculoPermitida("expirado", "ativo")).toBe(false);
    expect(transicaoVinculoPermitida("cancelado", "ativo")).toBe(false);
    expect(transicaoVinculoPermitida("ativo", "reservado")).toBe(false);
  });
  test("expiraEm = ativadoEm + 12 meses", () => {
    expect(calcularExpiracaoVinculo(new Date("2026-12-22T05:00:00.000Z")).toISOString()).toBe(
      "2027-12-22T05:00:00.000Z",
    );
    // 29/02/2028 + 12 meses → 28/02/2029 (como o Postgres)
    expect(calcularExpiracaoVinculo(new Date("2028-02-29T12:00:00.000Z")).toISOString()).toBe(
      "2029-02-28T12:00:00.000Z",
    );
  });
  test("vigente só se ativo e dentro do prazo", () => {
    const agora = new Date("2027-01-01T00:00:00.000Z");
    expect(vinculoVigente({ status: "ativo", expiraEm: new Date("2027-06-01T00:00:00.000Z") }, agora)).toBe(true);
    expect(vinculoVigente({ status: "ativo", expiraEm: new Date("2026-12-01T00:00:00.000Z") }, agora)).toBe(false);
    expect(vinculoVigente({ status: "reservado", expiraEm: null }, agora)).toBe(false);
    expect(vinculoVigente({ status: "ativo", expiraEm: null }, agora)).toBe(false);
  });
});

describe("migration 20261222030000_captadores_base_rls", () => {
  test("RLS ligado e sem grants para anon/authenticated nas 7 tabelas", () => {
    for (const t of TABELAS) {
      expect(MIGRATION).toContain('CREATE TABLE IF NOT EXISTS public."' + t + '"');
      expect(MIGRATION).toContain('ALTER TABLE public."' + t + '" ENABLE ROW LEVEL SECURITY;');
      expect(MIGRATION).toContain('REVOKE ALL ON TABLE public."' + t + '" FROM anon, authenticated;');
    }
  });
  test("nenhuma policy criada", () => {
    expect(/CREATE\s+POLICY/i.test(MIGRATION)).toBe(false);
  });
  test("índice único parcial: só um vínculo ativo por CPF", () => {
    expect(MIGRATION).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS "VinculoCaptadorPaciente_cpfHash_ativo_key"\s+ON public\."VinculoCaptadorPaciente"\("cpfHash"\)\s+WHERE "status" = 'ativo';/,
    );
  });
  test("aditiva: sem DROP TABLE/COLUMN, TRUNCATE ou DELETE", () => {
    expect(/\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM)\b/i.test(MIGRATION)).toBe(false);
  });
  test("colunas anuláveis em Consulta", () => {
    for (const c of ["captadorId", "pacienteSemContaId", "vinculoCaptadorId"]) {
      expect(MIGRATION).toContain('ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "' + c + '" TEXT;');
    }
  });
  test("não guarda CPF nem token em texto puro", () => {
    expect(/"cpf"\s+TEXT/i.test(MIGRATION)).toBe(false);
    expect(/"token"\s+TEXT/i.test(MIGRATION)).toBe(false);
  });
});
