/**
 * Regras do cadastro completo (paciente e médico).
 * Rodar: bun test ./src/lib/cadastro/regras.teste.ts
 */
import { describe, expect, test } from "bun:test";
import {
  chaveCrm,
  enderecoDaViaCep,
  mascaraCep,
  mascaraCnpj,
  mascaraCpf,
  mascaraTelefone,
  validarCrm,
  validarDadosMedico,
  validarDadosPaciente,
  validarEndereco,
  validarNome,
  validarRqe,
} from "./regras";

const AGORA = new Date("2026-12-08T15:00:00Z");
const ENDERECO = { cep: "74000000", logradouro: "Rua 1", numero: "10", complemento: "", bairro: "Centro", cidade: "Goiânia", uf: "go" };
const PACIENTE = {
  cpf: "529.982.247-25",
  dataNascimento: "1990-05-20",
  genero: "Feminino",
  telefone: "62999998888",
  endereco: ENDERECO,
};

describe("máscaras", () => {
  test("CPF", () => {
    expect(mascaraCpf("52998224725")).toBe("529.982.247-25");
    expect(mascaraCpf("5299")).toBe("529.9");
    expect(mascaraCpf("529.982.247-2599")).toBe("529.982.247-25");
  });
  test("CNPJ numérico e alfanumérico", () => {
    expect(mascaraCnpj("11222333000181")).toBe("11.222.333/0001-81");
    expect(mascaraCnpj("12abc34501de35")).toBe("12.ABC.345/01DE-35");
    expect(mascaraCnpj("11.222")).toBe("11.222");
    expect(mascaraCnpj("1122233300018199")).toBe("11.222.333/0001-81");
  });
  test("telefone celular e fixo", () => {
    expect(mascaraTelefone("62999998888")).toBe("(62) 99999-8888");
    expect(mascaraTelefone("6232221111")).toBe("(62) 3222-1111");
    expect(mascaraTelefone("6")).toBe("(6");
  });
  test("CEP", () => {
    expect(mascaraCep("74000000")).toBe("74000-000");
    expect(mascaraCep("740")).toBe("740");
  });
});

describe("paciente", () => {
  test("completo passa e normaliza", () => {
    const r = validarDadosPaciente({ ...PACIENTE, alergias: "Dipirona, camarão, dipirona" }, AGORA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.telefone).toBe("(62) 99999-8888");
    expect(r.valor.endereco.cep).toBe("74000-000");
    expect(r.valor.endereco.uf).toBe("GO");
    expect(r.valor.convenio).toBe("Particular");
    expect(JSON.parse(r.valor.alergias)).toEqual(["Dipirona", "camarão"]);
    expect(r.valor.idade).toBe(36);
  });
  test("CPF obrigatório e válido", () => {
    expect(validarDadosPaciente({ ...PACIENTE, cpf: "" }, AGORA)).toMatchObject({ ok: false, campo: "cpf" });
    expect(validarDadosPaciente({ ...PACIENTE, cpf: "111.111.111-11" }, AGORA)).toMatchObject({ ok: false, campo: "cpf" });
  });
  test("menor de 18 recusado", () => {
    expect(validarDadosPaciente({ ...PACIENTE, dataNascimento: "2010-01-01" }, AGORA)).toMatchObject({ ok: false, campo: "dataNascimento" });
  });
  test("sexo e telefone obrigatórios", () => {
    expect(validarDadosPaciente({ ...PACIENTE, genero: "" }, AGORA)).toMatchObject({ ok: false, campo: "genero" });
    expect(validarDadosPaciente({ ...PACIENTE, telefone: "" }, AGORA)).toMatchObject({ ok: false, campo: "telefone" });
  });
  test("endereço", () => {
    expect(validarEndereco({ ...ENDERECO, cep: "123" })).toMatchObject({ ok: false, campo: "cep" });
    expect(validarEndereco({ ...ENDERECO, numero: "" })).toMatchObject({ ok: false, campo: "numero" });
    expect(validarEndereco({ ...ENDERECO, uf: "XX" })).toMatchObject({ ok: false, campo: "uf" });
    const sn = validarEndereco({ ...ENDERECO, numero: "s/n" });
    expect(sn.ok && sn.valor.numero).toBe("S/N");
  });
  test("nome precisa de sobrenome", () => {
    expect(validarNome("Ana").ok).toBe(false);
    expect(validarNome("  Ana   Souza ")).toEqual({ ok: true, valor: "Ana Souza" });
  });
});

describe("médico", () => {
  const MEDICO = {
    cnpj: "11.222.333/0001-81",
    dataNascimento: "1985-03-10",
    genero: "Masculino",
    telefone: "(62) 99360-2088",
    crmNumero: "012345",
    crmUf: "go",
    especialidade: "Cardiologia",
    rqe: "",
  };
  test("completo passa; CRM no formato do admin", () => {
    const r = validarDadosMedico(MEDICO, AGORA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.crm).toBe("CRM 12345 GO");
    expect(r.valor.cnpj).toBe("11222333000181");
    expect(r.valor.cpf).toBe("");
  });
  test("documento: CPF ou CNPJ, um basta; CNPJ tem prioridade se ambos", () => {
    // Sem nenhum documento → erro.
    expect(validarDadosMedico({ ...MEDICO, cnpj: "" }, AGORA)).toMatchObject({ ok: false, campo: "cpf" });
    // CNPJ inválido → erro no campo cnpj.
    expect(validarDadosMedico({ ...MEDICO, cnpj: "11.222.333/0001-82" }, AGORA)).toMatchObject({ ok: false, campo: "cnpj" });
    // Só CPF (sem cnpj) → aceito, gravado formatado; cnpj vazio.
    const soCpf = { ...MEDICO } as Record<string, unknown>;
    delete soCpf.cnpj;
    soCpf.cpf = "529.982.247-25";
    const rc = validarDadosMedico(soCpf, AGORA);
    expect(rc.ok).toBe(true);
    if (rc.ok) {
      expect(rc.valor.cpf).toBe("529.982.247-25");
      expect(rc.valor.cnpj).toBe("");
    }
    // CPF inválido → erro no campo cpf.
    expect(validarDadosMedico({ ...soCpf, cpf: "529.982.247-26" }, AGORA)).toMatchObject({ ok: false, campo: "cpf" });
    // Ambos preenchidos → CNPJ vence, cpf vazio.
    const ambos = validarDadosMedico({ ...MEDICO, cpf: "529.982.247-25" }, AGORA);
    expect(ambos.ok && ambos.valor.cnpj).toBe("11222333000181");
    expect(ambos.ok && ambos.valor.cpf).toBe("");
    // CNPJ alfanumérico continua aceito.
    const alfa = validarDadosMedico({ ...MEDICO, cnpj: "12.abc.345/01de-35" }, AGORA);
    expect(alfa.ok && alfa.valor.cnpj).toBe("12ABC34501DE35");
  });
  test("especialidade Outra exige texto", () => {
    expect(validarDadosMedico({ ...MEDICO, especialidade: "Outra", especialidadeOutra: "" }, AGORA)).toMatchObject({ ok: false, campo: "especialidadeOutra" });
    const r = validarDadosMedico({ ...MEDICO, especialidade: "Outra", especialidadeOutra: "Endocrinologia" }, AGORA);
    expect(r.ok && r.valor.especialidade).toBe("Endocrinologia");
  });
  test("CRM e RQE", () => {
    expect(validarCrm("", "GO")).toMatchObject({ ok: false, campo: "crmNumero" });
    expect(validarCrm("123", "")).toMatchObject({ ok: false, campo: "crmUf" });
    expect(validarRqe("")).toEqual({ ok: true, valor: "" });
    expect(validarRqe("abc")).toMatchObject({ ok: false, campo: "rqe" });
  });
  test("chaveCrm compara formatos diferentes", () => {
    expect(chaveCrm("CRM 00123 SP")).toBe("123/SP");
    expect(chaveCrm("123/sp")).toBe("123/SP");
    expect(chaveCrm("CRM-SP 123")).toBe("123/SP");
    expect(chaveCrm("sem número")).toBeNull();
  });
});

describe("ViaCEP", () => {
  test("converte resposta e recusa erro", () => {
    expect(enderecoDaViaCep({ cep: "74000-000", logradouro: "Rua 1", bairro: "Centro", localidade: "Goiânia", uf: "GO" })).toEqual({
      cep: "74000-000",
      logradouro: "Rua 1",
      bairro: "Centro",
      cidade: "Goiânia",
      uf: "GO",
    });
    expect(enderecoDaViaCep({ erro: true })).toBeNull();
    expect(enderecoDaViaCep(null)).toBeNull();
  });
});
