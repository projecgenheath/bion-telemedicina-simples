/**
 * POST /api/admin/pacientes/[id]/revelar: sem registro de auditoria, sem
 * revelação (503, sem o dado). Com a auditoria gravada, devolve o dado.
 * Rodar: bun --conditions=react-server test "./src/app/api/admin/pacientes/[id]/revelar/rota.teste.ts"
 */
import { expect, mock, test } from "bun:test";

let auditoriaGravada = true;
mock.module("@/lib/server/auth", () => ({
  exigirPapel: async () => ({ id: "adm1", nome: "Admin", role: "ADMIN" }),
  registrarAudit: async () => null,
}));
mock.module("@/lib/server/dados", () => ({
  aplicarSideEffects: async () => ({
    notificacoes: [],
    audit: auditoriaGravada ? { id: "a1", acao: "PACIENTE_DADO_REVELADO" } : null,
  }),
}));
mock.module("@/lib/server/rate-limit", () => ({
  limitarAsync: async () => ({ permitido: true, restanteSeg: 0 }),
  resposta429: () => new Response("429", { status: 429 }),
}));
(globalThis as unknown as { prisma: unknown }).prisma = {
  user: {
    findFirst: async () => ({
      id: "p1", nome: "Paciente", email: "paciente@exemplo.com", role: "PACIENTE", status: "ativo",
      perfilPaciente: { cpf: "12345678909", telefone: "11999998888", dataNascimento: "1990-05-17" },
    }),
  },
};

const { POST } = await import("./route");
const chamar = () =>
  POST(
    new Request("http://x/api/admin/pacientes/p1/revelar", {
      method: "POST",
      body: JSON.stringify({ campo: "cpf", motivo: "Conferência de cadastro solicitada pelo titular" }),
    }) as never,
    { params: Promise.resolve({ id: "p1" }) },
  );

test("auditoria gravada: devolve o dado, sem cache", async () => {
  const r = await chamar();
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(await r.text()).toContain("12345678909");
});

test("auditoria falhou: 503 sem o dado e sem cache", async () => {
  auditoriaGravada = false;
  try {
    const r = await chamar();
    expect(r.status).toBe(503);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const texto = await r.text();
    expect(JSON.parse(texto).codigo).toBe("auditoria_indisponivel");
    expect(texto).not.toContain("12345678909");
  } finally {
    auditoriaGravada = true;
  }
});
