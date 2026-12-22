/**
 * Captadores (PR 4) — testes das regras puras: carteira de 12 meses,
 * validação do agendamento e whitelist LGPD.
 * Rodar: bun test src/lib/captador-agendamento.teste.ts
 */
import { describe, expect, test } from "bun:test";
import {
  cpfFinalMascarado,
  decidirVinculoCarteira,
  encontrarCamposProibidos,
  ERRO_PACIENTE_VINCULADO_OUTRO_CAPTADOR,
  serializarConsultaCaptador,
  statusVinculoParaExibicao,
  validarAgendamentoCaptador,
  type LinhaConsultaCaptador,
} from "./captador-agendamento";

const agora = new Date("2026-12-22T12:00:00Z");
const futuro = new Date("2027-06-01T00:00:00Z");
const passado = new Date("2026-12-01T00:00:00Z");

describe("carteira de 12 meses — proteção contra roubo de paciente", () => {
  test("409 quando OUTRO captador tem vínculo ativo não expirado", () => {
    const d = decidirVinculoCarteira(
      [{ id: "v1", captadorId: "outro", status: "ativo", expiraEm: futuro, reservadoEm: passado }],
      "eu",
      agora,
    );
    expect(d.tipo).toBe("bloqueado_outro_captador");
    expect(ERRO_PACIENTE_VINCULADO_OUTRO_CAPTADOR).not.toMatch(/outro captador [A-Z@]/);
  });

  test("bloqueia mesmo se o próprio captador também tiver reserva", () => {
    const d = decidirVinculoCarteira(
      [
        { id: "v1", captadorId: "outro", status: "ativo", expiraEm: futuro, reservadoEm: passado },
        { id: "v2", captadorId: "eu", status: "reservado", expiraEm: null, reservadoEm: passado },
      ],
      "eu",
      agora,
    );
    expect(d.tipo).toBe("bloqueado_outro_captador");
  });

  test("permite e reutiliza quando o vínculo ativo é do MESMO captador", () => {
    const d = decidirVinculoCarteira(
      [{ id: "v1", captadorId: "eu", status: "ativo", expiraEm: futuro, reservadoEm: passado }],
      "eu",
      agora,
    );
    expect(d).toEqual({ tipo: "reusar_ativo", vinculoId: "v1" });
  });

  test("permite quando o vínculo ativo de outro captador já expirou", () => {
    const d = decidirVinculoCarteira(
      [{ id: "v1", captadorId: "outro", status: "ativo", expiraEm: passado, reservadoEm: passado }],
      "eu",
      agora,
    );
    expect(d.tipo).toBe("criar_reserva");
  });

  test("reserva de outro captador não bloqueia (só vínculo ativo vale)", () => {
    const d = decidirVinculoCarteira(
      [{ id: "v1", captadorId: "outro", status: "reservado", expiraEm: null, reservadoEm: passado }],
      "eu",
      agora,
    );
    expect(d.tipo).toBe("criar_reserva");
  });

  test("cria reserva quando o CPF está livre", () => {
    expect(decidirVinculoCarteira([], "eu", agora).tipo).toBe("criar_reserva");
  });

  test("reutiliza a reserva existente do mesmo captador (a mais recente)", () => {
    const d = decidirVinculoCarteira(
      [
        { id: "antiga", captadorId: "eu", status: "reservado", expiraEm: null, reservadoEm: new Date("2026-12-01T00:00:00Z") },
        { id: "nova", captadorId: "eu", status: "reservado", expiraEm: null, reservadoEm: new Date("2026-12-20T00:00:00Z") },
        { id: "cancel", captadorId: "eu", status: "cancelado", expiraEm: null, reservadoEm: new Date("2026-12-21T00:00:00Z") },
      ],
      "eu",
      agora,
    );
    expect(d).toEqual({ tipo: "reusar_reserva", vinculoId: "nova" });
  });

  test("status do vínculo para exibição", () => {
    expect(statusVinculoParaExibicao({ status: "ativo", expiraEm: passado }, agora)).toBe("expirado");
    expect(statusVinculoParaExibicao({ status: "ativo", expiraEm: futuro }, agora)).toBe("ativo");
    expect(statusVinculoParaExibicao(null, agora)).toBe("sem_vinculo");
  });
});

describe("validação do agendamento", () => {
  const base = {
    medicoId: "m1",
    data: "2026-12-23",
    horario: "09:00",
    nomeCompleto: "Maria da Silva",
    cpf: "529.982.247-25",
    dataNascimento: "1990-05-10",
  };

  test("aceita dados mínimos e telefone opcional", () => {
    const r = validarAgendamentoCaptador(base, "2026-12-22");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.dados.cpfDigitos).toBe("52998224725");
      expect(r.dados.telefone).toBeNull();
    }
    const r2 = validarAgendamentoCaptador({ ...base, telefone: "(62) 99999-1234" }, "2026-12-22");
    expect(r2.ok && r2.dados.telefone).toBe("62999991234");
  });

  test("recusa CPF com dígitos verificadores errados", () => {
    const r = validarAgendamentoCaptador({ ...base, cpf: "529.982.247-26" }, "2026-12-22");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.campo).toBe("cpf");
  });

  test("recusa data de nascimento inválida ou futura e horário vedado", () => {
    expect(validarAgendamentoCaptador({ ...base, dataNascimento: "1990-02-30" }, "2026-12-22").ok).toBe(false);
    expect(validarAgendamentoCaptador({ ...base, dataNascimento: "2027-01-01" }, "2026-12-22").ok).toBe(false);
    expect(validarAgendamentoCaptador({ ...base, horario: "23:30" }, "2026-12-22").ok).toBe(false);
    expect(validarAgendamentoCaptador({ ...base, telefone: "123" }, "2026-12-22").ok).toBe(false);
    expect(validarAgendamentoCaptador(null, "2026-12-22").ok).toBe(false);
  });
});

describe("whitelist LGPD das respostas do captador", () => {
  const linhaSuja = {
    id: "c1",
    dataInicio: new Date("2026-12-23T12:00:00Z"),
    status: "em_espera",
    pago: false,
    valor: 200,
    especialidade: "Clínica geral",
    medico: { id: "m1", nome: "Dra. Ana", perfilMedico: { crm: "CRM 123", especialidade: "Clínica geral" } },
    pacienteSemConta: {
      nomeCompleto: "Maria da Silva",
      cpfUltimos4: "4725",
      cpfCifrado: "v1:segredo",
      cpfHash: "hash",
      dataNascimento: new Date("1990-05-10"),
    },
    vinculoCaptador: { status: "reservado", expiraEm: null },
    acessoConsulta: {
      expiraEm: new Date("2027-01-07T12:00:00Z"),
      revogadoEm: null,
      bloqueadoAte: null,
      tentativasFalhas: 0,
      ultimoAcessoEm: null,
      tokenHash: "nao-pode-sair",
    },
    comissoesCaptador: [],
    // Campos clínicos que jamais podem vazar, mesmo se vierem do banco:
    motivoConsulta: "dor no peito",
    resumoMedico: "resumo",
    evolucao: { texto: "evolução" },
    documentos: [{ tipo: "receita" }],
  } as unknown as LinhaConsultaCaptador;

  test("serializa só dados administrativos", () => {
    const dto = serializarConsultaCaptador(linhaSuja, agora);
    expect(encontrarCamposProibidos(dto)).toEqual([]);
    const json = JSON.stringify(dto);
    for (const proibido of ["dor no peito", "resumo", "evolução", "receita", "v1:segredo", "nao-pode-sair", "52998224725", "1990-05-10"]) {
      expect(json).not.toContain(proibido);
    }
    expect(dto.paciente).toEqual({ nome: "Maria da Silva", cpfFinal: "•••.•••.•••-4725" });
    expect(dto.pagamento).toBe("aguardando_pagamento");
    expect(dto.horario).toBe("09:00");
    expect(dto.data).toBe("2026-12-23");
    expect(dto.vinculo.status).toBe("reservado");
    expect(dto.comissaoPrevistaCentavos).toBe(1500); // 7,5% de R$ 200
    expect(Object.keys(dto).sort()).toEqual(
      ["acesso", "comissaoPrevistaCentavos", "data", "dataInicio", "horario", "id", "medico", "paciente", "pagamento", "status", "valorCentavos", "vinculo"].sort(),
    );
  });

  test("comissão da consulta paga vem do registro: estornada, sem registro ou de outro captador = 0", () => {
    const base = {
      id: "c1", captadorId: "a", dataInicio: new Date("2027-01-05T12:00:00Z"), status: "confirmada", pago: true, valor: 200,
      especialidade: "Clínica geral", medico: { id: "m", nome: "Dra. Ana", perfilMedico: null },
      pacienteSemConta: null, vinculoCaptador: null, acessoConsulta: null,
    };
    const prevista = (captadorId: string, status: string) =>
      serializarConsultaCaptador({ ...base, comissoesCaptador: [{ captadorId, valorCentavos: 1500, status }] }).comissaoPrevistaCentavos;
    expect([prevista("a", "confirmada"), prevista("a", "estornada"), prevista("b", "confirmada")]).toEqual([1500, 0, 0]);
    expect(serializarConsultaCaptador(base).comissaoPrevistaCentavos).toBe(0);
    expect(serializarConsultaCaptador({ ...base, pago: false }).comissaoPrevistaCentavos).toBe(1500);
  });

  test("detector encontra campos proibidos aninhados", () => {
    expect(encontrarCamposProibidos({ a: [{ cpfCifrado: "x" }], motivoConsulta: "y" }).sort()).toEqual(
      ["a[0].cpfCifrado", "motivoConsulta"].sort(),
    );
  });

  test("máscara do CPF mostra só os 4 últimos dígitos", () => {
    expect(cpfFinalMascarado("4725")).toBe("•••.•••.•••-4725");
    expect(cpfFinalMascarado(null)).toBe("•••.•••.•••-••");
  });
});
