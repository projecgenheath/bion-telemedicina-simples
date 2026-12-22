/** Rodar: bun test ./src/components/bion/acesso/entrar-paciente.teste.tsx */
import { expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({ useRouter: () => ({ push() {}, replace() {} }) }));
mock.module("next/font/google", () => ({ Poppins: () => ({ variable: "poppins", className: "poppins" }) }));
mock.module("@/lib/bion-store", () => ({ useBion: () => ({ entrar: async () => ({ ok: false }) }) }));
mock.module("@/lib/cadastro/google", () => ({ useGoogleDisponivel: () => false, mensagemErroLogin: () => null, entrarComGoogle: async () => ({ ok: false }) }));
const { TelaLogin } = await import("./TelaLogin");
const { InicioPortal, separar, situacao } = await import("@/components/bion/acesso-paciente/PortalPaciente");

const tela = (aba?: "paciente" | "conta") => renderToStaticMarkup(<TelaLogin voltar={null} abaInicial={aba} onCadastro={() => {}} />);
const PROIBIDAS = /receita|farm[aá]c|prescri|medicament/i;

test("aba padrão: só CPF e data de nascimento, sem e-mail nem senha", () => {
  const html = tela();
  expect(html).toContain('aria-pressed="true">Sou Paciente');
  expect(html).toContain('id="paciente-cpf"');
  expect(html).toContain('type="date"');
  expect(html).not.toMatch(/type="(email|password)"/);
  expect(html).not.toMatch(/google/i);
});

test("aba da conta mantém e-mail e senha, cadastros e Google oculto", () => {
  const html = tela("conta");
  expect(html).toContain('type="email"');
  expect(html).toContain('type="password"');
  expect(html).toContain('href="/captador/cadastro"');
  expect(html).toContain("Quero atender na BION");
  expect(html).not.toContain('id="paciente-cpf"');
  expect(html).not.toMatch(/google/i);
});

test("nenhuma palavra proibida nas duas abas de /entrar", () => {
  for (const aba of ["paciente", "conta"] as const) expect(tela(aba).replace(/<[^>]+>/g, " ")).not.toMatch(PROIBIDAS);
});

test("portal: CPF mascarado, próximas primeiro e situação de cada consulta", () => {
  const c = (id: string, dataInicio: string, p: { status?: string; pago?: boolean; sala?: "antes" | "aberta" | "fechada"; podePagar?: boolean; podeEntrar?: boolean } = {}) => ({
    consulta: { id, medico: "Dra. " + id, crm: null, especialidade: "Clínica", dataInicio, valor: 1, status: p.status ?? "confirmada", pago: p.pago ?? true, reservaExpiraEm: null },
    sala: { estado: p.sala ?? ("antes" as const), abreEm: dataInicio, fechaEm: dataInicio },
    aceitePendente: false,
    podePagar: p.podePagar ?? false,
    podeEntrar: p.podeEntrar ?? false,
  });
  const consultas = [
    c("tres", "2026-12-30T12:00:00Z", { status: "em_espera", pago: false, podePagar: true }),
    c("dois", "2026-12-22T12:00:00Z", { sala: "aberta", podeEntrar: true }),
    c("um", "2026-12-01T12:00:00Z", { status: "concluida", sala: "fechada" }),
  ];
  expect(separar(consultas).proximas.map((x) => x.consulta.id)).toEqual(["dois", "tres"]);
  expect(separar(consultas).anteriores.map((x) => x.consulta.id)).toEqual(["um"]);
  expect(consultas.map(situacao)).toEqual(["Aguardando pagamento", "Sala aberta", "Concluída"]);
  const html = renderToStaticMarkup(
    <InicioPortal dados={{ agoraServidor: "", paciente: { nome: "Maria Teste", cpf: "***.***.*47-25" }, consultas, documentos: [] }} onAbrir={() => {}} />,
  );
  expect(html).toContain("Olá, Maria");
  expect(html).toContain("***.***.*47-25");
});
