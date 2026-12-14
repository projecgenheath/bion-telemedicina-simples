import { describe, expect, test } from "bun:test";
import { arquivosDestaConsulta } from "./arquivos-da-consulta";

const lista = [
  { nome: "a", pacienteId: "p1", consulta: "Consulta em andamento" },
  { nome: "b", pacienteId: "p2", consulta: "outra" },
  { nome: "c", pacienteId: null, consulta: "c1" },
];

describe("arquivosDestaConsulta", () => {
  test("sem paciente e sem consulta não devolve a lista inteira", () => {
    expect(arquivosDestaConsulta(lista, "", undefined)).toEqual([]);
  });

  test("traz o arquivo do paciente e o que guarda o id da consulta no rótulo", () => {
    expect(arquivosDestaConsulta(lista, "p1", "c1").map((a) => a.nome)).toEqual(["a", "c"]);
  });

  test("outro paciente sem esse id não aparece", () => {
    expect(arquivosDestaConsulta(lista, "p9", "c9")).toEqual([]);
  });
});
