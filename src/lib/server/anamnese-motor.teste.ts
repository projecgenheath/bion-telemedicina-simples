import { describe, expect, test } from "bun:test";
import { turnoMotor, type MotorCtx } from "./anamnese-motor";

const ctx: MotorCtx = {
  nomePaciente: "Paciente Demo",
  primeiroNome: "Paciente",
  especialidade: "Clínica Geral",
  medico: "Dr. Médico Demo",
  quando: "9 de dezembro",
  genero: "M",
  perfil: { alergias: [], comorbidades: [], medicamentos: [] },
};

describe("card da triagem", () => {
  test("Falta de ar fecha a queixa", () => {
    const aberto = turnoMotor({ mensagem: "", etapa: "queixa", coleta: {}, ctx, cartao: true });
    const saida = turnoMotor({
      mensagem: "Falta de ar",
      etapa: "queixa",
      coleta: aberto.coleta,
      ctx,
      cartao: true,
    });
    expect(saida.etapa_concluida).toBe(true);
    expect(saida.coleta.queixa.relato).toBe("Falta de ar");
    expect(saida.coleta.historia._n).toBe(1);
  });

  test("Há alguns dias fecha a história", () => {
    const aberto = turnoMotor({ mensagem: "", etapa: "historia", coleta: {}, ctx, cartao: true });
    const saida = turnoMotor({
      mensagem: "Há alguns dias",
      etapa: "historia",
      coleta: aberto.coleta,
      ctx,
      cartao: true,
    });
    expect(saida.etapa_concluida).toBe(true);
    expect(saida.coleta.historia.inicio).toBe("Há alguns dias");
  });

  test("Vou enviar depois fecha os documentos", () => {
    const aberto = turnoMotor({ mensagem: "", etapa: "documentos", coleta: {}, ctx, cartao: true });
    const saida = turnoMotor({
      mensagem: "Vou enviar depois",
      etapa: "documentos",
      coleta: aberto.coleta,
      ctx,
      cartao: true,
    });
    expect(saida.etapa_concluida).toBe(true);
    expect(saida.coleta.documentos.anexado).toBe(false);
  });

  test("fora do card, Falta de ar não fecha a etapa", () => {
    const aberto = turnoMotor({ mensagem: "", etapa: "queixa", coleta: {}, ctx });
    const saida = turnoMotor({ mensagem: "Falta de ar", etapa: "queixa", coleta: aberto.coleta, ctx });
    expect(saida.etapa_concluida).toBe(false);
  });
});
