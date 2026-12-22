/** Rodar: bun test ./src/components/bion/acesso-paciente/aceite.teste.tsx */
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { TEXTO_ACEITE_TELECONSULTA } from "@/lib/acesso-paciente-link";
import { PainelConsulta, type EstadoAcesso } from "./PainelConsulta";

const dados: EstadoAcesso = {
  agoraServidor: "2026-12-22T12:00:00Z",
  paciente: "Maria",
  aceitePendente: true,
  consulta: {
    id: "c1",
    medico: "Dra. Ana",
    crm: null,
    especialidade: "Clínica",
    dataInicio: "2026-12-23T12:00:00Z",
    valor: 150,
    status: "em_espera",
    pago: false,
    reservaExpiraEm: "2026-12-22T14:00:00Z",
  },
  sala: { estado: "antes", abreEm: "2026-12-23T11:30:00Z", fechaEm: "2026-12-23T14:00:00Z" },
};
const tela = (d: EstadoAcesso) =>
  renderToStaticMarkup(<PainelConsulta base="/api/c/t" dados={d} retorno={null} onMudou={async () => {}} onEntrarSala={() => {}} />);
const pagando = (prazo: string) => ({ ...dados, aceitePendente: false, consulta: { ...dados.consulta, reservaExpiraEm: prazo } });

test("aceite: texto intacto, caixas desmarcadas e links reais em nova aba", () => {
  const html = tela(dados);
  expect(html.replace(/<[^>]+>/g, "")).toContain(TEXTO_ACEITE_TELECONSULTA);
  expect(html.match(/type="checkbox"/g)?.length).toBe(2);
  expect(html).not.toContain("checked");
  for (const url of ["/termos-de-uso", "/politica-de-privacidade"]) {
    const links = html.match(new RegExp(`<a [^>]*href="${url}"[^>]*>`, "g")) ?? [];
    expect(links.length).toBe(2);
    for (const a of links) expect(a).toContain('target="_blank" rel="noopener noreferrer"');
    expect(existsSync(`src/app${url}/page.tsx`)).toBe(true);
  }
});

test("pagamento mostra o prazo real daquela consulta", () => {
  expect(tela(pagando("2026-12-22T14:00:00Z"))).toContain("Pague até 11:00 (horário de Brasília)");
  expect(tela(pagando("2026-12-23T04:00:00Z"))).toContain("Pague até 23/12/2026, 01:00");
  const vencido = tela(pagando("2026-12-22T11:59:00Z"));
  expect(vencido).toContain("Prazo encerrado");
  expect(vencido).not.toContain("Pagar consulta");
});
