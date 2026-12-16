import { test, expect } from "bun:test";
import { abaVisivel, deveConsultar } from "./polling-visivel";

test("aba oculta nunca consulta", () => {
  expect(deveConsultar(false, 0, 10_000_000, 1000)).toBe(false);
});

test("aba visível consulta só depois do intervalo", () => {
  expect(deveConsultar(true, 1_000, 1_500, 60_000)).toBe(false);
  expect(deveConsultar(true, 1_000, 61_000, 60_000)).toBe(true);
});

test("folga de jitter do timer", () => {
  expect(deveConsultar(true, 0, 59_900, 60_000)).toBe(true);
});

test("abaVisivel lê visibilityState", () => {
  expect(abaVisivel({ visibilityState: "hidden" })).toBe(false);
  expect(abaVisivel({ visibilityState: "visible" })).toBe(true);
  expect(abaVisivel(undefined)).toBe(true);
});
