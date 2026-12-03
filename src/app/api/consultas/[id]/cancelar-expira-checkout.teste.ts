/**
 * N-01 (b), pela ROTA: PATCH /api/consultas/[id] { acao: "cancelar" } de uma
 * consulta NÃO paga tenta expirar a sessão de checkout aberta (melhor
 * esforço: Stripe fora do ar não desfaz o cancelamento). Consulta paga não
 * chama o expire. Postgres LOCAL descartável; pula sem PAGAMENTO_TESTE_DB.
 * Rodar: PAGAMENTO_TESTE_DB=postgresql://postgres@localhost:55491/postgres \
 *   DATABASE_URL=$PAGAMENTO_TESTE_DB \
 *   bun --conditions=react-server test ./src/app/api/consultas/[id]/cancelar-expira-checkout.teste.ts
 */
import { expect, mock, test } from "bun:test";

const local = !!process.env.PAGAMENTO_TESTE_DB && process.env.DATABASE_URL === process.env.PAGAMENTO_TESTE_DB
  && !/supabase\.(co|com)/.test(process.env.DATABASE_URL ?? "");

let usuarioSessao = { id: "", nome: "Paciente", role: "PACIENTE" };
const chamadas: [string, string | null | undefined][] = [];
let respostaGateway: boolean | Error = true;

if (local) {
  // after() do Next exige escopo de requisição; aqui os efeitos tardios
  // (broadcast/push) não importam.
  const ns = await import("next/server");
  mock.module("next/server", () => ({ ...ns, after: () => {} }));
  const auth = await import("@/lib/server/auth");
  mock.module("@/lib/server/auth", () => ({ ...auth, exigirSessao: async () => usuarioSessao }));
  mock.module("@/lib/server/rate-limit", () => ({
    limitarAsync: async () => ({ permitido: true, restanteSeg: 0 }),
    resposta429: () => new Response(null, { status: 429 }),
  }));
  const gw = await import("@/lib/server/gateway-pagamento");
  mock.module("@/lib/server/gateway-pagamento", () => ({
    ...gw,
    gatewayCheckout: () => ({
      ...gw.gatewayStripe,
      async expirarSessao(id: string, conta?: string | null) {
        chamadas.push([id, conta]);
        if (respostaGateway instanceof Error) throw respostaGateway;
        return respostaGateway;
      },
    }),
  }));
}

async function preparar(pago: boolean) {
  const { db } = await import("@/lib/db");
  const s = Math.random().toString(36).slice(2);
  const medico = await db.user.create({ data: { nome: `Médico ${s}`, email: `m-${s}@t.local`, senhaHash: "x", role: "MEDICO" } });
  const paciente = await db.user.create({ data: { nome: `Paciente ${s}`, email: `p-${s}@t.local`, senhaHash: "x", role: "PACIENTE" } });
  // 5 dias à frente, 15:00 de São Paulo (fora de janela vedada e sem multa).
  const d = new Date(Date.now() + 5 * 86_400_000);
  d.setUTCHours(18, 0, 0, 0);
  const consulta = await db.consulta.create({
    data: { pacienteId: paciente.id, medicoId: medico.id, especialidade: "Clínica Geral", dataInicio: d, status: pago ? "confirmada" : "em_espera", valor: 150, pago },
  });
  const sessao = `cs_test_${s}`;
  await db.pagamento.create({
    data: { consultaId: consulta.id, valor: 150, metodo: "cartao", status: pago ? "confirmado" : "pendente", via: "webhook", stripeCheckoutSessionId: sessao },
  });
  usuarioSessao = { id: paciente.id, nome: paciente.nome, role: "PACIENTE" };
  return { db, consulta, sessao };
}

async function cancelar(id: string) {
  const { PATCH } = await import("./route");
  return PATCH(
    new Request(`http://x/api/consultas/${id}`, { method: "PATCH", body: JSON.stringify({ acao: "cancelar", motivo: "imprevisto" }) }) as never,
    { params: Promise.resolve({ id }) },
  );
}

test.skipIf(!local)("cancelar consulta não paga expira a sessão de checkout", async () => {
  chamadas.length = 0;
  respostaGateway = true;
  const { db, consulta, sessao } = await preparar(false);
  const r = await cancelar(consulta.id);
  expect(r.status).toBe(200);
  expect((await db.consulta.findUnique({ where: { id: consulta.id } }))?.status).toBe("cancelada");
  expect(chamadas).toEqual([[sessao, null]]);
});

test.skipIf(!local)("Stripe fora do ar não desfaz o cancelamento", async () => {
  chamadas.length = 0;
  respostaGateway = new Error("stripe fora do ar");
  const { db, consulta, sessao } = await preparar(false);
  const r = await cancelar(consulta.id);
  expect(r.status).toBe(200);
  expect((await db.consulta.findUnique({ where: { id: consulta.id } }))?.status).toBe("cancelada");
  expect(chamadas).toEqual([[sessao, null]]);
});

test.skipIf(!local)("consulta paga cancelada não chama o expire (segue o reembolso normal)", async () => {
  chamadas.length = 0;
  respostaGateway = true;
  const { db, consulta } = await preparar(true);
  const r = await cancelar(consulta.id);
  expect(r.status).toBe(200);
  expect(chamadas).toEqual([]);
  const pg = await db.pagamento.findUnique({ where: { consultaId: consulta.id }, include: { reembolsos: true } });
  expect(pg?.reembolsos.length).toBe(1);
});
