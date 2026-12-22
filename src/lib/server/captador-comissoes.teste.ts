/**
 * Captadores (PR 7) — vínculo de 12 meses, comissão de 7,5%, estorno e repasse manual.
 * Chama as funções reais do servidor (confirmação, reembolso, chargeback, lote)
 * com um banco em memória. Com CAPTADOR_TESTE_DB (Postgres LOCAL descartável),
 * os mesmos cenários rodam no banco de verdade, com concorrência.
 * Rodar: bun --conditions=react-server test ./src/lib/server/captador-comissoes.teste.ts
 */
import { beforeEach, describe, expect, mock, test } from "bun:test";
import { criarBancoFalso } from "./captador-banco-falso.teste-util";

process.env.BION_COFRE_CHAVE ??= Buffer.alloc(32, 7).toString("base64");
const URL_REAL = process.env.CAPTADOR_TESTE_DB;
if (URL_REAL) {
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(URL_REAL)) throw new Error("CAPTADOR_TESTE_DB: só banco local.");
  process.env.DATABASE_URL = URL_REAL;
} else {
  (globalThis as unknown as { prisma: unknown }).prisma = criarBancoFalso();
}

let papel = "ADMIN";
let adminId = "";
let usuarioCaptadorId = "";
let pacienteLogadoId = "";
mock.module("@/lib/server/auth", () => ({
  exigirPapel: async (...papeis: string[]) => {
    if (!papeis.includes(papel)) throw Object.assign(new Error("Acesso negado"), { status: 403 });
    return { id: papel === "ADMIN" ? adminId : usuarioCaptadorId, nome: "Teste", email: "t@t.local", role: papel };
  },
  exigirSessao: async () => ({ id: pacienteLogadoId, nome: "Teste", email: "t@t.local", role: "PACIENTE" }),
  registrarAudit: async () => null,
}));

mock.module("@/lib/server/emails-agendados", () => ({ enviarEmailConsultaAgendadaUmaVez: async () => undefined }));

// after() só existe dentro de uma requisição do Next: push e e-mail ficam de fora.
const nextServer = await import("next/server");
mock.module("next/server", () => ({ ...nextServer, after: () => undefined }));
const { NextRequest } = nextServer;
const { db } = await import("@/lib/db");
const { hashCpf } = await import("./cofre");
const { confirmarPagamentoSeMudou } = await import("./pagamentos");
const { criarReembolsoSeDevido, decidirReembolsoManual, pedirReembolsoManual } = await import("./financeiro");
const { creditarComissaoCaptador, disputaEstornaComissao, estornarComissaoCaptador, estornarComissaoPorDisputa, estornarComissaoPorReembolsoStripe } = await import("./captador-comissoes");
const { cancelarRepasseCaptador, criarRepasseCaptador, pagarRepasseCaptador, saldosCaptadores } = await import("./captador-repasses");
const { calcularExpiracaoVinculo } = await import("@/lib/captadores-modelo");
const { validarAcaoRepasse, PACIENTE_DA_CARTEIRA } = await import("@/lib/captador-repasses");
const { encontrarCamposProibidos } = await import("@/lib/captador-agendamento");
const rotaRepasses = await import("@/app/api/admin/captadores/repasses/route");
const rotaRepasse = await import("@/app/api/admin/captadores/repasses/[id]/route");
const rotaComissoes = await import("@/app/api/captador/comissoes/route");

const DIA = 86_400_000;
let n = 0;
const uid = () => `${Date.now().toString(36)}${(++n).toString(36)}${Math.random().toString(36).slice(2, 7)}`;
let cpf = "";
let cpfHash = "";
let medicoId = "";
let pscId = "";

async function usuario(role: string) {
  const id = uid();
  return db.user.create({ data: { nome: `${role} ${id}`, email: `${id}@t.local`, senhaHash: "x", role } });
}
async function captador(status = "aprovado") {
  const u = await usuario("CAPTADOR");
  const p = await db.perfilCaptador.create({
    data: { usuarioId: u.id, status, slug: `c-${uid()}`, nomeExibicao: "Captador", tipoChavePix: "email", chavePix: "cap@pix.local" },
  });
  return { ...p, usuarioId: u.id };
}
const reservar = (captadorId: string) =>
  db.vinculoCaptadorPaciente.create({ data: { captadorId, cpfHash, pacienteSemContaId: pscId, status: "reservado" } });

/** Consulta com cobrança pendente. Sem `vinculo`: o paciente marcou direto pelo app (CPF na conta). */
async function consulta(o: { captadorId?: string; vinculoId?: string; valor?: number; status?: string } = {}) {
  const paciente = await usuario("PACIENTE");
  const cap = o.captadorId ? await db.perfilCaptador.findUniqueOrThrow({ where: { id: o.captadorId } }) : null;
  if (!o.captadorId) await db.perfilPaciente.create({ data: { userId: paciente.id, cpf } });
  const c = await db.consulta.create({
    data: {
      pacienteId: paciente.id, medicoId, especialidade: "Clínica Geral", dataInicio: new Date(Date.now() + 3 * DIA),
      status: o.status ?? "em_espera", valor: o.valor ?? 200, pago: false,
      ...(cap ? { captadorId: o.captadorId, vinculoCaptadorId: o.vinculoId, pacienteSemContaId: pscId, agendadoPorUserId: cap.usuarioId } : {}),
    },
  });
  const pagamento = await db.pagamento.create({
    data: { consultaId: c.id, valor: o.valor ?? 200, metodo: "cartao", status: "pendente", via: "webhook" },
  });
  return { id: c.id, pagamentoId: pagamento.id, pacienteId: paciente.id };
}
const pagar = (c: { pagamentoId: string }) => confirmarPagamentoSeMudou(c.pagamentoId, "webhook");
const comissao = (consultaId: string) => db.comissaoCaptador.findUnique({ where: { consultaId } });
const vinculo = (id: string) => db.vinculoCaptadorPaciente.findUniqueOrThrow({ where: { id } });
const lote = (id: string) => db.repasseCaptador.findUniqueOrThrow({ where: { id } });
const gerar = (captadorId: string) => db.$transaction((tx) => criarRepasseCaptador(tx, { captadorId, adminId }));
const marcarPago = (id: string, extra: { valorEsperadoCentavos?: number } = {}) =>
  db.$transaction((tx) => pagarRepasseCaptador(tx, { id, adminId, referenciaPagamento: "E123", observacao: null, ...extra }));
const estornar = (consultaId: string) => db.$transaction((tx) => estornarComissaoCaptador(tx, consultaId, "cancelamento"));

/** Captador com carteira ativa e uma consulta paga de R$ 200 (comissão de R$ 15). */
async function carteiraAtiva() {
  const cap = await captador();
  const v = await reservar(cap.id);
  const c = await consulta({ captadorId: cap.id, vinculoId: v.id });
  await pagar(c);
  return { cap, v, c };
}

beforeEach(async () => {
  papel = "ADMIN";
  cpf = String(Math.floor(1e10 + Math.random() * 8.9e10));
  cpfHash = hashCpf(cpf)!;
  adminId = (await usuario("ADMIN")).id;
  medicoId = (await usuario("MEDICO")).id;
  pscId = (await db.pacienteSemConta.create({
    data: { cpfHash, cpfCifrado: "cifrado", nomeCompleto: "Maria da Silva", dataNascimento: new Date("1990-01-01") },
  })).id;
});

describe("vínculo de 12 meses", () => {
  test("1º pagamento ativa a reserva por 12 meses e credita 7,5%", async () => {
    const { cap, v, c } = await carteiraAtiva();
    const ativo = await vinculo(v.id);
    expect(ativo.status).toBe("ativo");
    expect(ativo.expiraEm).toEqual(calcularExpiracaoVinculo(ativo.ativadoEm!));
    expect(ativo.consultaOrigemId).toBe(c.id);
    expect(await comissao(c.id)).toMatchObject({
      captadorId: cap.id, pagamentoId: c.pagamentoId, vinculoId: v.id,
      baseCalculoCentavos: 20000, percentualBps: 750, valorCentavos: 1500, status: "confirmada",
    });
  });

  test("webhook repetido não duplica a comissão nem estende o vínculo", async () => {
    const { v, c } = await carteiraAtiva();
    const antes = await vinculo(v.id);
    const primeira = await comissao(c.id);
    expect((await pagar(c)).mudou).toBe(false);
    const depois = new Date(Date.now() + 60 * DIA);
    expect(await db.$transaction((tx) => creditarComissaoCaptador(tx, c.pagamentoId, depois))).toBe("ja_registrada");
    expect((await vinculo(v.id)).expiraEm).toEqual(antes.expiraEm);
    expect(await comissao(c.id)).toEqual(primeira);
  });

  test("consulta marcada direto pelo paciente dentro dos 12 meses gera comissão e não estende o prazo", async () => {
    const { cap, v } = await carteiraAtiva();
    const antes = await vinculo(v.id);
    const direta = await consulta({ valor: 133.33 });
    await pagar(direta);
    expect(await comissao(direta.id)).toMatchObject({ captadorId: cap.id, vinculoId: v.id, baseCalculoCentavos: 13333, valorCentavos: 1000 });
    expect(await db.consulta.findUnique({ where: { id: direta.id } })).toMatchObject({ captadorId: cap.id, vinculoCaptadorId: v.id });
    expect((await vinculo(v.id)).expiraEm).toEqual(antes.expiraEm);
  });

  test("vínculo vencido vira expirado: sem comissão na direta e livre para outro captador", async () => {
    const { v } = await carteiraAtiva();
    await db.vinculoCaptadorPaciente.update({ where: { id: v.id }, data: { ativadoEm: new Date(Date.now() - 366 * DIA), expiraEm: new Date(Date.now() - 1000) } });
    const direta = await consulta();
    await pagar(direta);
    expect(await comissao(direta.id)).toBeNull();
    expect((await vinculo(v.id)).status).toBe("expirado");
    const outro = await captador();
    const v2 = await reservar(outro.id);
    const c2 = await consulta({ captadorId: outro.id, vinculoId: v2.id });
    await pagar(c2);
    expect((await vinculo(v2.id)).status).toBe("ativo");
    expect((await comissao(c2.id))?.captadorId).toBe(outro.id);
  });

  test("duas reservas do mesmo CPF: a primeira paga vence, a outra é cancelada e não rouba a comissão", async () => {
    const a = await captador();
    const b = await captador();
    const va = await reservar(a.id);
    const vb = await reservar(b.id);
    const ca = await consulta({ captadorId: a.id, vinculoId: va.id });
    const cb = await consulta({ captadorId: b.id, vinculoId: vb.id });
    await pagar(cb);
    await pagar(ca);
    expect((await vinculo(vb.id)).status).toBe("ativo");
    expect((await vinculo(va.id)).status).toBe("cancelado");
    expect((await comissao(ca.id))?.captadorId).toBe(b.id);
    // A consulta continua registrada em nome de quem agendou.
    expect((await db.consulta.findUnique({ where: { id: ca.id } }))?.captadorId).toBe(a.id);
  });

  test("reserva de outra consulta não é ativada por consulta direta", async () => {
    const cap = await captador();
    const v = await reservar(cap.id);
    const direta = await consulta();
    await pagar(direta);
    expect((await vinculo(v.id)).status).toBe("reservado");
    expect(await comissao(direta.id)).toBeNull();
  });

  test("captador suspenso no momento do pagamento não ativa nem recebe; o pagamento confirma", async () => {
    const cap = await captador("suspenso");
    const v = await reservar(cap.id);
    const c = await consulta({ captadorId: cap.id, vinculoId: v.id });
    expect((await pagar(c)).mudou).toBe(true);
    expect((await vinculo(v.id)).status).toBe("reservado");
    expect(await comissao(c.id)).toBeNull();
  });

  test("pagamento de consulta já cancelada é devolvido sem ativar nem creditar", async () => {
    const cap = await captador();
    const v = await reservar(cap.id);
    const c = await consulta({ captadorId: cap.id, vinculoId: v.id, status: "cancelada" });
    await pagar(c);
    expect(await db.reembolso.count({ where: { pagamentoId: c.pagamentoId } })).toBe(1);
    expect((await vinculo(v.id)).status).toBe("reservado");
    expect(await comissao(c.id)).toBeNull();
  });

  test("troca na espera do médico: a base é o valor da consulta nova, não a diferença paga", async () => {
    const { cap, v, c } = await carteiraAtiva();
    const nova = await consulta({ captadorId: cap.id, vinculoId: v.id, valor: 260 });
    await db.consulta.update({ where: { id: nova.id }, data: { consultaOrigemId: c.id } });
    await db.pagamento.update({ where: { id: nova.pagamentoId }, data: { valor: 60, gatewayRef: `espera:${uid()}` } });
    await pagar(nova);
    expect(await comissao(nova.id)).toMatchObject({ baseCalculoCentavos: 26000, valorCentavos: 1950 });
    // Contestar o cartão da consulta original derruba também a comissão da nova.
    const stripeDisputeId = `dp_${uid()}`;
    await db.chargeback.create({
      data: { stripeDisputeId, pagamentoId: c.pagamentoId, consultaId: c.id, valorCentavos: 20000, statusStripe: "lost" },
    });
    await estornarComissaoPorDisputa(stripeDisputeId);
    expect((await comissao(nova.id))?.status).toBe("estornada");
  });

  test("sem captador nada muda: pagamento comum só confirma", async () => {
    const c = await consulta();
    expect((await pagar(c)).mudou).toBe(true);
    expect(await comissao(c.id)).toBeNull();
  });
});

describe("estorno", () => {
  test("cancelamento estorna uma vez só", async () => {
    const { c } = await carteiraAtiva();
    expect(await estornar(c.id)).toBe("estornada");
    const primeira = await comissao(c.id);
    expect(primeira).toMatchObject({ status: "estornada", motivoEstorno: "cancelamento" });
    expect(primeira?.estornadaEm).toBeInstanceOf(Date);
    expect(await estornar(c.id)).toBe("ja_estornada");
    expect(await comissao(c.id)).toEqual(primeira);
  });

  test("reembolso total e parcial (multa) estornam a comissão inteira", async () => {
    const { cap, v, c } = await carteiraAtiva();
    const c2 = await consulta({ captadorId: cap.id, vinculoId: v.id });
    await pagar(c2);
    for (const [id, valorCentavos, multaCentavos] of [[c.id, 20000, 0], [c2.id, 10000, 10000]] as const) {
      await db.$transaction((tx) =>
        criarReembolsoSeDevido(tx, { consultaId: id, valorCentavos, multaCentavos, motivo: "pedido_paciente", solicitadoPor: "x" }),
      );
      expect((await comissao(id))?.status).toBe("estornada");
    }
    expect((await vinculo(v.id)).status).toBe("ativo");
  });

  test("reembolso manual da falta do paciente estorna", async () => {
    const { c } = await carteiraAtiva();
    const dataInicio = new Date(Date.now() - DIA);
    const { pacienteId } = await db.consulta.update({ where: { id: c.id }, data: { status: "falta_paciente", dataInicio } });
    await db.eventoConsulta.create({
      data: { consultaId: c.id, tipo: "falta_paciente", por: "sistema", motivo: "falta_paciente", dataAnterior: dataInicio },
    });
    const r = await pedirReembolsoManual({ consultaId: c.id, pacienteId, justificativa: "Tive uma emergência em casa." });
    expect(r.ok).toBe(true);
    expect((await comissao(c.id))?.status).toBe("estornada");
  });

  test("pedido em análise só estorna quando o admin aprova", async () => {
    const { cap, v, c } = await carteiraAtiva();
    const c2 = await consulta({ captadorId: cap.id, vinculoId: v.id });
    await pagar(c2);
    const pedido = (pagamentoId: string) =>
      db.reembolso.create({
        data: { pagamentoId, valorCentavos: 20000, motivo: "falta_paciente", status: "em_analise", origem: "manual", solicitadoPor: "x" },
      });
    const [r1, r2] = [await pedido(c.pagamentoId), await pedido(c2.pagamentoId)];
    await decidirReembolsoManual({ reembolsoId: r1.id, adminId, decisao: "negar", resposta: "Fora do prazo combinado." });
    await decidirReembolsoManual({ reembolsoId: r2.id, adminId, decisao: "aprovar" });
    expect((await comissao(c.id))?.status).toBe("confirmada");
    expect((await comissao(c2.id))?.status).toBe("estornada");
  });

  test("chargeback estorna; consulta prévia do banco e disputa ganha não", async () => {
    expect(["needs_response", "under_review", "lost"].every(disputaEstornaComissao)).toBe(true);
    expect(["warning_needs_response", "warning_closed", "won"].some(disputaEstornaComissao)).toBe(false);
    const { c } = await carteiraAtiva();
    const stripeDisputeId = `dp_${uid()}`;
    await db.chargeback.create({
      data: { stripeDisputeId, pagamentoId: c.pagamentoId, consultaId: c.id, valorCentavos: 20000, statusStripe: "warning_needs_response" },
    });
    expect(await estornarComissaoPorDisputa(stripeDisputeId)).toBe("sem_comissao");
    await db.chargeback.update({ where: { stripeDisputeId }, data: { statusStripe: "needs_response" } });
    expect(await estornarComissaoPorDisputa(stripeDisputeId)).toBe("estornada");
    expect(await estornarComissaoPorDisputa(stripeDisputeId)).toBe("ja_estornada");
    expect((await comissao(c.id))?.motivoEstorno).toBe("chargeback");
  });

  test("reembolso feito direto no painel do Stripe estorna; reembolso que falhou não", async () => {
    const { c } = await carteiraAtiva();
    const stripePaymentIntentId = `pi_${uid()}`;
    await db.pagamento.update({ where: { id: c.pagamentoId }, data: { stripePaymentIntentId } });
    const evento = (type: string, status: string) => ({ type, data: { object: { id: "re_1", payment_intent: stripePaymentIntentId, charge: null, status } } });
    expect(await estornarComissaoPorReembolsoStripe(evento("refund.failed", "failed"))).toBe("sem_comissao");
    expect(await estornarComissaoPorReembolsoStripe(evento("refund.created", "succeeded"))).toBe("estornada");
    expect(await estornarComissaoPorReembolsoStripe(evento("charge.refunded", "succeeded"))).toBe("ja_estornada");
  });

  test("em lote aberto: sai do lote e recalcula; lote vazio é cancelado", async () => {
    const { cap, v, c } = await carteiraAtiva();
    const c2 = await consulta({ captadorId: cap.id, vinculoId: v.id, valor: 100 });
    await pagar(c2);
    const r = await gerar(cap.id);
    expect(r).toMatchObject({ valorTotalCentavos: 2250, quantidadeConsultas: 2 });
    await estornar(c.id);
    expect((await comissao(c.id))?.repasseCaptadorId).toBeNull();
    expect(await lote(r.id)).toMatchObject({ status: "aberto", valorTotalCentavos: 750, quantidadeConsultas: 1 });
    await expect(marcarPago(r.id, { valorEsperadoCentavos: 2250 })).rejects.toMatchObject({ status: 409 });
    await estornar(c2.id);
    expect(await lote(r.id)).toMatchObject({ status: "cancelado", valorTotalCentavos: 0, quantidadeConsultas: 0 });
  });

  test("já paga: registra o estorno sem reescrever o lote pago e mostra o valor a recuperar", async () => {
    const { cap, c } = await carteiraAtiva();
    const r = await gerar(cap.id);
    await marcarPago(r.id);
    expect(await estornar(c.id)).toBe("estornada_apos_paga");
    const depois = await comissao(c.id);
    expect(depois).toMatchObject({ status: "estornada", repasseCaptadorId: r.id });
    expect(depois?.pagaEm).toBeInstanceOf(Date);
    expect(await lote(r.id)).toMatchObject({ status: "pago", valorTotalCentavos: 1500, quantidadeConsultas: 1 });
    expect(await saldosCaptadores(db, cap.id)).toMatchObject([{ saldoCentavos: 0, estornadoAposPagoCentavos: 1500 }]);
  });
});

describe("repasse manual", () => {
  const req = (metodo: string, corpo?: unknown, qs = "") =>
    new NextRequest(`http://x/api/admin/captadores/repasses${qs}`, { method: metodo, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
  const patch = (id: string, corpo: unknown) => rotaRepasse.PATCH(req("PATCH", corpo), { params: Promise.resolve({ id }) });

  test("ciclo pela API: saldo → lote → pago; lote fechado não paga nem cancela de novo", async () => {
    const { cap, c } = await carteiraAtiva();
    const antes = await (await rotaRepasses.GET(req("GET", undefined, `?captadorId=${cap.id}`))).json();
    expect(antes.saldos).toMatchObject([{ captadorId: cap.id, saldoCentavos: 1500, quantidadeConsultas: 1 }]);

    const criado = await rotaRepasses.POST(req("POST", { captadorId: cap.id }));
    expect(criado.status).toBe(201);
    expect(criado.headers.get("cache-control")).toBe("no-store");
    const { repasse } = await criado.json();
    expect(repasse).toMatchObject({ status: "aberto", valorTotalCentavos: 1500, quantidadeConsultas: 1, chavePix: "cap@pix.local", tipoChavePix: "email" });
    expect((await lote(repasse.id)).criadoPorId).toBe(adminId);
    // Sem saldo livre: não cria lote vazio.
    expect((await rotaRepasses.POST(req("POST", { captadorId: cap.id }))).status).toBe(409);
    expect(await db.repasseCaptador.count({ where: { captadorId: cap.id } })).toBe(1);

    expect((await patch(repasse.id, { acao: "marcar_pago" })).status).toBe(400);
    const pago = await patch(repasse.id, { acao: "marcar_pago", comprovanteRef: "E2E-1", observacao: "ok", valorEsperadoCentavos: 1500 });
    expect(pago.status).toBe(200);
    expect(await lote(repasse.id)).toMatchObject({ status: "pago", comprovanteRef: "E2E-1", observacao: "ok", pagoPorId: adminId });
    expect(await comissao(c.id)).toMatchObject({ status: "paga", repasseCaptadorId: repasse.id });
    expect((await patch(repasse.id, { acao: "marcar_pago", referenciaPagamento: "E2E-2" })).status).toBe(409);
    expect((await patch(repasse.id, { acao: "cancelar" })).status).toBe(409);
    expect((await lote(repasse.id)).comprovanteRef).toBe("E2E-1");

    const lista = await (await rotaRepasses.GET(req("GET", undefined, `?status=pago&captadorId=${cap.id}`))).json();
    expect(lista.repasses).toHaveLength(1);
    expect((await rotaRepasses.GET(req("GET", undefined, "?status=xx"))).status).toBe(400);
  });

  test("cancelar o lote aberto devolve as comissões, que entram em outro lote", async () => {
    const { cap, c } = await carteiraAtiva();
    const r = await gerar(cap.id);
    await db.$transaction((tx) => cancelarRepasseCaptador(tx, { id: r.id, observacao: null }));
    expect((await lote(r.id)).status).toBe("cancelado");
    expect(await comissao(c.id)).toMatchObject({ status: "confirmada", repasseCaptadorId: null });
    await expect(marcarPago(r.id)).rejects.toMatchObject({ status: 409 });
    expect((await gerar(cap.id)).valorTotalCentavos).toBe(1500);
  });

  test("sem chave PIX não gera lote; só admin acessa", async () => {
    const { cap } = await carteiraAtiva();
    await db.perfilCaptador.update({ where: { id: cap.id }, data: { chavePix: null } });
    await expect(gerar(cap.id)).rejects.toMatchObject({ status: 409 });
    papel = "CAPTADOR";
    expect((await rotaRepasses.GET(req("GET"))).status).toBe(403);
    expect((await rotaRepasses.POST(req("POST", { captadorId: cap.id }))).status).toBe(403);
    expect((await patch("x", { acao: "cancelar" })).status).toBe(403);
  });

  test("validação da ação", () => {
    expect(validarAcaoRepasse({ acao: "apagar" }).ok).toBe(false);
    expect(validarAcaoRepasse({ acao: "marcar_pago", referenciaPagamento: "https://x/y" }).ok).toBe(false);
    expect(validarAcaoRepasse({ acao: "marcar_pago", referenciaPagamento: " E1  2 " })).toMatchObject({ ok: true, valor: { referenciaPagamento: "E1 2" } });
  });
});

test("painel do captador: números reais, só os dele, sem identificar paciente que marcou direto", async () => {
  const { cap } = await carteiraAtiva();
  await pagar(await consulta());
  await gerar(cap.id);
  usuarioCaptadorId = cap.usuarioId;
  papel = "CAPTADOR";
  const res = await rotaComissoes.GET();
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  const corpo = await res.json();
  expect(corpo.resumo).toEqual({ carteiraAtivos: 1, carteiraReservados: 0, aReceberCentavos: 3000, pagasCentavos: 0, estornadasCentavos: 0 });
  expect(corpo.comissoes.map((c: { paciente: string }) => c.paciente).sort()).toEqual(["Maria da Silva", PACIENTE_DA_CARTEIRA]);
  expect(corpo.repasses).toMatchObject([{ status: "aberto", valorTotalCentavos: 3000 }]);
  expect(encontrarCamposProibidos(corpo)).toEqual([]);
  expect(JSON.stringify(corpo)).not.toContain(cpf);
  expect(JSON.stringify(corpo)).not.toContain("Clínica Geral");

  usuarioCaptadorId = (await captador()).usuarioId;
  const outro = await (await rotaComissoes.GET()).json();
  expect([outro.comissoes, outro.repasses]).toEqual([[], []]);
});

describe.skipIf(!URL_REAL)("Postgres local", () => {
  test("agenda e link do captador: só as que ele agendou, mesmo com a direta na carteira", async () => {
    const { cap, c } = await carteiraAtiva();
    const direta = await consulta();
    await pagar(direta);
    expect((await db.consulta.findUnique({ where: { id: direta.id } }))?.captadorId).toBe(cap.id);
    usuarioCaptadorId = cap.usuarioId;
    papel = "CAPTADOR";
    const { GET } = await import("@/app/api/captador/consultas/route");
    const corpo = await (await GET(new NextRequest("http://x/api/captador/consultas"))).json();
    expect(corpo.consultas.map((x: { id: string }) => x.id)).toEqual([c.id]);
    const { POST } = await import("@/app/api/captador/consultas/[id]/link/revogar/route");
    const revogar = (id: string) => POST(new NextRequest("http://x", { method: "POST" }), { params: Promise.resolve({ id }) });
    expect((await revogar(direta.id)).status).toBe(404);
    expect(await (await revogar(c.id)).json()).not.toEqual({ erro: "Consulta não encontrada." });
  });

  test("PATCH cancelar pela API do paciente (com multa) estorna a comissão", async () => {
    const { c } = await carteiraAtiva();
    await db.consulta.update({ where: { id: c.id }, data: { dataInicio: new Date(Date.now() + 3 * 3_600_000), createdAt: new Date(Date.now() - 10 * DIA) } });
    pacienteLogadoId = c.pacienteId;
    const { PATCH } = await import("@/app/api/consultas/[id]/route");
    const res = await PATCH(
      new NextRequest(`http://x/api/consultas/${c.id}`, { method: "PATCH", body: JSON.stringify({ acao: "cancelar", motivo: "Não vou poder" }) }),
      { params: Promise.resolve({ id: c.id }) },
    );
    expect([res.status, (await db.consulta.findUnique({ where: { id: c.id } }))?.status]).toEqual([200, "cancelada"]);
    expect((await db.reembolso.findFirst({ where: { pagamentoId: c.pagamentoId } }))?.valorCentavos).toBe(10000);
    expect(await comissao(c.id)).toMatchObject({ status: "estornada", motivoEstorno: "cancelamento" });
  });

  test("webhooks e reservas simultâneos: um vínculo ativo e uma comissão por consulta", async () => {
    const caps = await Promise.all([captador(), captador(), captador()]);
    const cs: { id: string; pagamentoId: string }[] = [];
    for (const cap of caps) {
      const v = await reservar(cap.id);
      cs.push(await consulta({ captadorId: cap.id, vinculoId: v.id }));
    }
    await Promise.all(cs.flatMap((c) => [pagar(c), pagar(c)]));
    const ativos = await db.vinculoCaptadorPaciente.findMany({ where: { cpfHash, status: "ativo" } });
    expect(ativos).toHaveLength(1);
    const comissoes = await db.comissaoCaptador.findMany({ where: { consultaId: { in: cs.map((c) => c.id) } } });
    expect(comissoes).toHaveLength(3);
    expect(new Set(comissoes.map((c) => c.captadorId))).toEqual(new Set([ativos[0].captadorId]));
  });

  test("dois lotes ao mesmo tempo: um só; pagar contra estornar fecha a conta", async () => {
    const { cap, v, c } = await carteiraAtiva();
    await pagar(await consulta({ captadorId: cap.id, vinculoId: v.id }));
    const lotes = await Promise.allSettled([gerar(cap.id), gerar(cap.id)]);
    expect(lotes.filter((l) => l.status === "fulfilled")).toHaveLength(1);
    const r = await db.repasseCaptador.findFirstOrThrow({ where: { captadorId: cap.id } });
    await Promise.allSettled([marcarPago(r.id), estornar(c.id)]);
    const final = await lote(r.id);
    const soma = await db.comissaoCaptador.aggregate({ where: { repasseCaptadorId: r.id }, _sum: { valorCentavos: true } });
    expect(final.status).toBe("pago");
    expect(final.valorTotalCentavos).toBe(soma._sum.valorCentavos ?? 0);
    expect((await comissao(c.id))?.status).toBe("estornada");
  });
});
