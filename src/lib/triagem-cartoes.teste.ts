import { describe, expect, test } from "bun:test";
import {
  arquivoParaEnvio,
  atalhosVisiveis,
  corrigirRespostaColetada,
  linhasPerfilTriagem,
  perguntaVisivel,
  textoRespostaCartao,
  valorRespostaCurtaNegativa,
} from "./triagem-cartoes";

describe("linhasPerfilTriagem", () => {
  test("mostra peso, telefone e doença, e esconde cpf e e-mail mesmo se vierem no objeto", () => {
    const linhas = linhasPerfilTriagem({
      idade: 30,
      genero: "Feminino",
      telefone: "11999990000",
      peso: "62",
      altura: "168",
      alergias: ["dipirona"],
      comorbidades: [],
      medicamentos: ["losartana"],
    });
    const texto = linhas.map((l) => `${l.rotulo}: ${l.valor}`).join(" | ");
    expect(texto).toContain("Idade: 30 anos");
    expect(texto).toContain("Peso: 62 kg");
    expect(texto).toContain("Altura: 168 cm");
    expect(texto).toContain("Telefone: 11999990000");
    expect(texto).toContain("Alergias: dipirona");
    expect(texto).not.toContain("cpf");
    expect(texto).not.toContain("mail");
  });

  test("não mostra convênio ao paciente, nem o Particular automático", () => {
    const linhas = linhasPerfilTriagem({ idade: 30, convenio: "Particular" });
    const texto = linhas.map((l) => `${l.rotulo}: ${l.valor}`).join(" | ");
    expect(texto).toContain("Idade: 30 anos");
    expect(texto).not.toContain("Convênio");
    expect(texto).not.toContain("Particular");
  });

  test("não repete a unidade quando o peso já vem com kg", () => {
    const peso = linhasPerfilTriagem({ peso: "62 kg" }).find((l) => l.rotulo === "Peso");
    expect(peso?.valor).toBe("62 kg");
  });
});

describe("atalhos e pergunta", () => {
  test("com doença no perfil não oferece o chip que apaga o sentido", () => {
    const p = { alergias: ["dipirona"], comorbidades: ["hipertensão"] };
    expect(atalhosVisiveis("antecedentes", p)).not.toContain("Nenhuma doença");
    expect(perguntaVisivel("antecedentes", p)).toContain("já está no seu perfil");
  });

  test("sem remédio no perfil a pergunta de medicamento continua aberta", () => {
    expect(atalhosVisiveis("medicamentos", { medicamentos: [] })).toContain("Não tomo nada");
    expect(perguntaVisivel("medicamentos", { medicamentos: [] })).toBeNull();
  });
});

describe("corrigirRespostaColetada", () => {
  test("troca a frase visível e mantém o resto do cartão", () => {
    const bloco = corrigirRespostaColetada({ registro: "Hipertensão", _n: 2, _turnos: 1 }, "Diabetes");
    expect(textoRespostaCartao(bloco)).toBe("Diabetes");
    expect(bloco.registro).toBe("Diabetes");
    expect(bloco._n).toBe(2);
  });

  test("cartão vazio ganha a frase nova", () => {
    const bloco = corrigirRespostaColetada(undefined, "  Asma  ");
    expect(textoRespostaCartao(bloco)).toBe("Asma");
    expect(bloco.registro).toBe("Asma");
  });
});

describe("valorRespostaCurtaNegativa", () => {
  test("nenhuma com lista no perfil vira sem novidade", () => {
    expect(valorRespostaCurtaNegativa("antecedentes", "nenhuma doenca", "Nenhuma doença", true)).toBe(
      "sem novidade além do perfil",
    );
  });

  test("nenhuma sem lista continua nada a registrar", () => {
    expect(valorRespostaCurtaNegativa("antecedentes", "nenhuma", "Nenhuma", false)).toBe("nada a registrar");
  });

  test("frase longa não entra na regra curta", () => {
    expect(valorRespostaCurtaNegativa("medicamentos", "nao tomo nada alem do que o medico passou ontem a noite", "x".repeat(50), true)).toBeNull();
  });
});

describe("arquivoParaEnvio", () => {
  test("arquivo com tipo permanece", () => {
    const f = new File(["a"], "exame.pdf", { type: "application/pdf" });
    expect(arquivoParaEnvio(f)).toBe(f);
  });

  test("foto sem tipo vira jpeg", () => {
    const f = arquivoParaEnvio(new File(["a"], "image.jpg", { type: "" }));
    expect(f.name).toBe("image.jpg");
    expect(f.type).toBe("image/jpeg");
  });
});
