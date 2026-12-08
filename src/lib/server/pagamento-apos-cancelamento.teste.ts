/**
 * N-01 (auditoria do backend do paciente, 03/12/2026) contra um Postgres
 * LOCAL descartável (nunca produção). Pula sem PAGAMENTO_TESTE_DB.
 *  (a) pagamento confirmado pelo webhook com a consulta JÁ cancelada →
 *      exatamente UM reembolso integral; reentrega do webhook não duplica;
 *  (b) cancelar consulta NÃO paga tenta expirar a sessão de checkout
 *      (melhor esforço: erro no gateway não lança).
 * Rodar: PAGAMENTO_TESTE_DB=postgresql://postgres@localhost:55491/postgres \
 *   DATABASE_URL=$PAGAMENTO_TESTE_DB \
 *   bun --conditions=react-server src/lib/server/pagamento-apos-cancelamento.teste.ts
 */
export {};
if (!process.env.PAGAMENTO_TESTE_DB) {
  console.log("pagamento-apos-cancelamento (integração): pulado (sem PAGAMENTO_TESTE_DB)");
  process.exit(0);
}
if (/supabase\.(co|com)/.test(process.env.DATABASE_URL ?? "")) throw new Error("Só banco local.");
if (process.env.DATABASE_URL !== process.env.PAGAMENTO_TESTE_DB) throw new Error("DATABASE_URL precisa ser o banco local do teste.");

const { db } = await import("@/lib/db");
const pg = await import("./pagamentos");
const { expirarCheckoutDaConsultaCancelada } = await import("./cancelamento-checkout");

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const a = JSON.stringify(obtido);
  const b = JSON.stringify(esperado);
  if (a === b) ok++;
  else { falhas++; console.error(`FALHOU ${nome}\n  obtido:   ${a}\n  esperado: ${b}`); }
}

const sufixo = Date.now().toString(36);
async function usuario(role: string) {
  return db.user.create({ data: { nome: `${role} ${sufixo}`, email: `${role}-${Math.random()}@t.local`, senhaHash: "x", role } });
}
const medico = await usuario("MEDICO");
const paciente = await usuario("PACIENTE");
const futuro = () => new Date(Date.now() + 3 * 86_400_000);

async function cenario(o: { status: string; dataInicio?: Date; gatewayRef?: string; sessao?: string | null; conta?: string | null; pagamentoStatus?: string }) {
  const consulta = await db.consulta.create({
    data: {
      pacienteId: paciente.id, medicoId: medico.id, especialidade: "Clínica Geral",
      dataInicio: o.dataInicio ?? futuro(), status: o.status, valor: 150, pago: false,
    },
  });
  const pagamento = await db.pagamento.create({
    data: {
      consultaId: consulta.id, valor: 150, metodo: "cartao", status: o.pagamentoStatus ?? "pendente", via: "webhook",
      ...(o.gatewayRef ? { gatewayRef: o.gatewayRef } : {}),
      stripeCheckoutSessionId: o.sessao === undefined ? `cs_test_${Math.random().toString(36).slice(2)}` : o.sessao,
      stripeContaMedico: o.conta ?? null,
    },
  });
  return { consulta, pagamento };
}
const reembolsos = (pagamentoId: string) =>
  db.reembolso.findMany({ where: { pagamentoId }, select: { valorCentavos: true, multaCentavos: true, motivo: true, status: true, solicitadoPor: true } });

// (a) pago depois de cancelada → um reembolso integral; reentrega não duplica.
{
  const { consulta, pagamento } = await cenario({ status: "cancelada" });
  const r1 = await pg.confirmarPagamentoSeMudou(pagamento.id, "webhook");
  igual("a: confirmou", [r1.mudou, r1.pagamento?.status], [true, "confirmado"]);
  igual("a: um reembolso integral", await reembolsos(pagamento.id), [
    { valorCentavos: 15000, multaCentavos: 0, motivo: pg.MOTIVO_REEMBOLSO_PAGAMENTO_APOS_CANCELAMENTO, status: "aprovado", solicitadoPor: "sistema" },
  ]);
  const c1 = await db.consulta.findUnique({ where: { id: consulta.id }, select: { status: true, pago: true } });
  igual("a: consulta continua cancelada (e pago = o dinheiro entrou)", c1, { status: "cancelada", pago: true });
  const audit = await db.auditLog.count({ where: { acao: "PAGAMENTO_CONSULTA_CANCELADA_REEMBOLSADO", entidadeId: pagamento.id } });
  igual("a: auditado", audit, 1);
  const aviso = await db.notificacao.count({ where: { usuarioId: paciente.id, titulo: "Pagamento devolvido" } });
  igual("a: paciente avisado", aviso, 1);
  // Reentrega do webhook (checkout.session.completed repetido / async_payment_succeeded).
  const r2 = await pg.confirmarPagamentoSeMudou(pagamento.id, "webhook");
  const r3 = await pg.confirmarPagamentoSeMudou(pagamento.id, "webhook");
  igual("a: reentrega não muda", [r2.mudou, r3.mudou], [false, false]);
  igual("a: reentrega não duplica o reembolso", (await reembolsos(pagamento.id)).length, 1);
  igual("a: reentrega não duplica auditoria", await db.auditLog.count({ where: { acao: "PAGAMENTO_CONSULTA_CANCELADA_REEMBOLSADO", entidadeId: pagamento.id } }), 1);
  igual("a: reentrega não duplica aviso", await db.notificacao.count({ where: { usuarioId: paciente.id, titulo: "Pagamento devolvido" } }), 1);
}

// (a) duas entregas SIMULTÂNEAS: só uma confirma, um reembolso só.
{
  const { pagamento } = await cenario({ status: "cancelada" });
  const [x, y] = await Promise.all([
    pg.confirmarPagamentoSeMudou(pagamento.id, "webhook"),
    pg.confirmarPagamentoSeMudou(pagamento.id, "webhook"),
  ]);
  igual("a: simultâneas — uma confirma", [x.mudou, y.mudou].filter(Boolean).length, 1);
  igual("a: simultâneas — um reembolso", (await reembolsos(pagamento.id)).length, 1);
}

// Consulta aberta: confirma e NÃO reembolsa (fluxo normal intacto).
{
  const { consulta, pagamento } = await cenario({ status: "em_espera" });
  const r = await pg.confirmarPagamentoSeMudou(pagamento.id, "webhook");
  igual("normal: confirma", r.mudou, true);
  igual("normal: sem reembolso", (await reembolsos(pagamento.id)).length, 0);
  igual("normal: consulta confirmada e paga", await db.consulta.findUnique({ where: { id: consulta.id }, select: { status: true, pago: true } }), { status: "confirmada", pago: true });
}

// Horário vencido: segue a trava (pendente + auditoria crítica), sem reembolso duplicado.
{
  const { pagamento } = await cenario({ status: "cancelada", dataInicio: new Date(Date.now() - 3_600_000) });
  const r = await pg.confirmarPagamentoSeMudou(pagamento.id, "webhook");
  igual("vencida: não confirma", [r.mudou, r.pagamento?.status], [false, "pendente"]);
  igual("vencida: sem reembolso aqui", (await reembolsos(pagamento.id)).length, 0);
  igual("vencida: auditada como antes", await db.auditLog.count({ where: { acao: "PAGAMENTO_CONSULTA_VENCIDA", entidadeId: pagamento.id } }), 1);
}

// Sala de espera (gatewayRef "espera:") tem fluxo próprio: nada aqui.
{
  const { pagamento } = await cenario({ status: "cancelada", gatewayRef: "espera:abc" });
  await pg.confirmarPagamentoSeMudou(pagamento.id, "webhook");
  igual("espera: sem reembolso nesta função", (await reembolsos(pagamento.id)).length, 0);
}

// "simulado" (admin marcando pago) não ganha reembolso automático.
{
  const { pagamento } = await cenario({ status: "cancelada" });
  await pg.confirmarPagamentoSeMudou(pagamento.id, "simulado");
  igual("simulado: sem reembolso", (await reembolsos(pagamento.id)).length, 0);
}

// Regra pura.
igual("regra: webhook + cancelada", pg.deveReembolsarPagamentoTardio({ gatewayRef: null, consulta: { status: "cancelada" } }, "webhook"), true);
igual("regra: aguardando_reagendamento não", pg.deveReembolsarPagamentoTardio({ gatewayRef: null, consulta: { status: "aguardando_reagendamento" } }, "webhook"), false);
igual("regra: sem consulta (renovação) não", pg.deveReembolsarPagamentoTardio({ gatewayRef: null, consulta: null }, "webhook"), false);

// (b) cancelar consulta não paga → tenta expirar a sessão.
type Chamada = [string, string | null | undefined];
function gatewayFalso(respostas: (boolean | Error)[] = [true]) {
  const chamadas: Chamada[] = [];
  return {
    chamadas,
    gateway: {
      async expirarSessao(id: string, conta?: string | null) {
        chamadas.push([id, conta]);
        const r = respostas.shift() ?? true;
        if (r instanceof Error) throw r;
        return r;
      },
    },
  };
}
{
  const { consulta, pagamento } = await cenario({ status: "cancelada" });
  const f = gatewayFalso([true]);
  igual("b: expirou", await expirarCheckoutDaConsultaCancelada(consulta.id, f.gateway), true);
  igual("b: chamou com a sessão, conta da plataforma", f.chamadas, [[pagamento.stripeCheckoutSessionId!, null]]);
}
{
  const { consulta, pagamento } = await cenario({ status: "cancelada", conta: "acct_medico" });
  const f = gatewayFalso([false, true]);
  igual("b: conta do médico falhou, tenta plataforma", await expirarCheckoutDaConsultaCancelada(consulta.id, f.gateway), true);
  igual("b: ordem das tentativas", f.chamadas, [[pagamento.stripeCheckoutSessionId!, "acct_medico"], [pagamento.stripeCheckoutSessionId!, null]]);
}
{
  const { consulta } = await cenario({ status: "cancelada" });
  const f = gatewayFalso([new Error("stripe fora do ar")]);
  igual("b: erro no Stripe não lança", await expirarCheckoutDaConsultaCancelada(consulta.id, f.gateway), false);
}
{
  const { consulta } = await cenario({ status: "cancelada", sessao: null });
  const f = gatewayFalso();
  igual("b: sem sessão, nada", [await expirarCheckoutDaConsultaCancelada(consulta.id, f.gateway), f.chamadas.length], [false, 0]);
}
{
  const { consulta } = await cenario({ status: "cancelada", pagamentoStatus: "confirmado" });
  const f = gatewayFalso();
  igual("b: pagamento já confirmado, nada", [await expirarCheckoutDaConsultaCancelada(consulta.id, f.gateway), f.chamadas.length], [false, 0]);
}

await db.$disconnect();
console.log(`pagamento-apos-cancelamento: ${ok} ok, ${falhas} falhas`);
if (falhas) process.exit(1);
