/**
 * Negrito do chat do paciente: pares de `**` viram <strong> sem asterisco
 * literal; só o marcador aberto sem par volta como texto.
 * Rodar: bun --conditions=react-server test ./src/components/bion/paciente/chat-negrito.teste.tsx
 */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TextoComNegrito } from "./ChatListaMensagens";

const html = (t: string) => renderToStaticMarkup(<TextoComNegrito texto={t} />);

test("negrito fechado não deixa asterisco literal", () => {
  const h = html("Olá! Sou a **BION IA**. A **triagem** é opcional.");
  expect(h).toContain("<strong>BION IA</strong>");
  expect(h).toContain("<strong>triagem</strong>");
  expect(h).not.toContain("**");
});

test("marcador aberto sem par aparece literal, sem negrito", () => {
  const h = html("Tudo bem — a triagem é **opcional");
  expect(h).toContain("**opcional");
  expect(h).not.toContain("<strong>");
});

test("mistura: fechado vira negrito, aberto no fim fica literal", () => {
  const h = html("A **b** C **d E");
  expect(h).toContain("<strong>b</strong>");
  expect(h).toContain(" C ");
  expect(h).toContain("**d E");
  expect(h).not.toContain("** C");
});

test("texto sem marcador sai intacto", () => {
  expect(html("Sem negrito aqui.")).toBe("<span>Sem negrito aqui.</span>");
});
