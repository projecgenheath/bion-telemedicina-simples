import "server-only";
import type { Prisma } from "@prisma/client";
import { travarRepasseCaptador } from "@/lib/server/captador-comissoes";
import type { RepasseCaptadorDTO, SaldoCaptadorDTO } from "@/lib/captador-repasses";
import type { StatusRepasseCaptador } from "@/lib/captadores-modelo";

/**
 * Captadores (PR 7) — repasse MANUAL ao captador. O admin gera o lote, faz o
 * PIX fora do sistema e registra a referência. Nada aqui move dinheiro.
 */

type Tx = Prisma.TransactionClient;

function erroHttp(status: number, mensagem: string): Error & { status: number } {
  return Object.assign(new Error(mensagem), { status });
}

const SELECT_REPASSE = {
  id: true,
  captadorId: true,
  valorTotalCentavos: true,
  quantidadeConsultas: true,
  status: true,
  observacao: true,
  comprovanteRef: true,
  tipoChavePix: true,
  chavePix: true,
  criadoEm: true,
  pagoEm: true,
  canceladoEm: true,
  captador: { select: { nomeExibicao: true, slug: true } },
  pagoPor: { select: { nome: true } },
} as const;

type LinhaRepasse = Prisma.RepasseCaptadorGetPayload<{ select: typeof SELECT_REPASSE }>;

function paraDTO(r: LinhaRepasse): RepasseCaptadorDTO {
  return {
    id: r.id,
    captadorId: r.captadorId,
    captadorNome: r.captador.nomeExibicao,
    captadorSlug: r.captador.slug,
    valorTotalCentavos: r.valorTotalCentavos,
    quantidadeConsultas: r.quantidadeConsultas,
    status: r.status as StatusRepasseCaptador,
    observacao: r.observacao,
    referenciaPagamento: r.comprovanteRef,
    tipoChavePix: r.tipoChavePix,
    chavePix: r.chavePix,
    criadoEm: r.criadoEm.toISOString(),
    pagoEm: r.pagoEm?.toISOString() ?? null,
    canceladoEm: r.canceladoEm?.toISOString() ?? null,
    pagoPorNome: r.pagoPor?.nome ?? null,
  };
}

async function lerRepasse(tx: Tx, id: string): Promise<RepasseCaptadorDTO> {
  return paraDTO(await tx.repasseCaptador.findUniqueOrThrow({ where: { id }, select: SELECT_REPASSE }));
}

export async function listarRepassesCaptador(
  tx: Tx,
  filtro: { status?: StatusRepasseCaptador; captadorId?: string },
): Promise<RepasseCaptadorDTO[]> {
  const linhas = await tx.repasseCaptador.findMany({
    where: {
      ...(filtro.status ? { status: filtro.status } : {}),
      ...(filtro.captadorId ? { captadorId: filtro.captadorId } : {}),
    },
    orderBy: { criadoEm: "desc" },
    take: 200,
    select: SELECT_REPASSE,
  });
  return linhas.map(paraDTO);
}

/** Comissões confirmadas e livres, por captador, e o que foi estornado depois de pago. */
export async function saldosCaptadores(tx: Tx, captadorId?: string): Promise<SaldoCaptadorDTO[]> {
  const dono = captadorId ? { captadorId } : {};
  const [livres, aRecuperar] = await Promise.all([
    tx.comissaoCaptador.groupBy({
      by: ["captadorId"],
      where: { ...dono, status: "confirmada", repasseCaptadorId: null },
      _sum: { valorCentavos: true },
      _count: { _all: true },
    }),
    tx.comissaoCaptador.groupBy({
      by: ["captadorId"],
      where: { ...dono, status: "estornada", pagaEm: { not: null } },
      _sum: { valorCentavos: true },
    }),
  ]);
  const ids = [...new Set([...livres, ...aRecuperar].map((g) => g.captadorId))];
  if (ids.length === 0) return [];
  const perfis = await tx.perfilCaptador.findMany({
    where: { id: { in: ids } },
    select: { id: true, nomeExibicao: true, slug: true, status: true, tipoChavePix: true, chavePix: true },
  });
  return perfis
    .map((p) => {
      const livre = livres.find((g) => g.captadorId === p.id);
      return {
        captadorId: p.id,
        captadorNome: p.nomeExibicao,
        captadorSlug: p.slug,
        captadorStatus: p.status,
        tipoChavePix: p.tipoChavePix,
        chavePix: p.chavePix,
        saldoCentavos: livre?._sum.valorCentavos ?? 0,
        quantidadeConsultas: livre?._count._all ?? 0,
        estornadoAposPagoCentavos: aRecuperar.find((g) => g.captadorId === p.id)?._sum.valorCentavos ?? 0,
      };
    })
    .sort((a, b) => b.saldoCentavos - a.saldoCentavos);
}

/** Junta num lote aberto TODAS as comissões confirmadas e livres do captador. */
export async function criarRepasseCaptador(tx: Tx, d: { captadorId: string; adminId: string }): Promise<RepasseCaptadorDTO> {
  const perfil = await tx.perfilCaptador.findUnique({
    where: { id: d.captadorId },
    select: { id: true, tipoChavePix: true, chavePix: true },
  });
  if (!perfil) throw erroHttp(404, "Captador não encontrado.");
  if (!perfil.chavePix) throw erroHttp(409, "Este captador não tem chave PIX cadastrada.");
  await travarRepasseCaptador(tx, perfil.id);
  const lote = await tx.repasseCaptador.create({
    data: {
      captadorId: perfil.id,
      status: "aberto",
      tipoChavePix: perfil.tipoChavePix,
      chavePix: perfil.chavePix,
      criadoPorId: d.adminId,
    },
    select: { id: true },
  });
  const { count } = await tx.comissaoCaptador.updateMany({
    where: { captadorId: perfil.id, status: "confirmada", repasseCaptadorId: null },
    data: { repasseCaptadorId: lote.id },
  });
  // O erro desfaz a transação inteira, inclusive o lote vazio.
  if (count === 0) throw erroHttp(409, "Este captador não tem comissão disponível para repasse.");
  const soma = await tx.comissaoCaptador.aggregate({
    where: { repasseCaptadorId: lote.id },
    _sum: { valorCentavos: true },
  });
  await tx.repasseCaptador.update({
    where: { id: lote.id },
    data: { valorTotalCentavos: soma._sum.valorCentavos ?? 0, quantidadeConsultas: count },
  });
  return lerRepasse(tx, lote.id);
}

/** Trava o captador e só então relê o lote: precisa continuar aberto. */
async function travarLoteAberto(tx: Tx, id: string) {
  const dono = await tx.repasseCaptador.findUnique({ where: { id }, select: { captadorId: true } });
  if (!dono) throw erroHttp(404, "Repasse não encontrado.");
  await travarRepasseCaptador(tx, dono.captadorId);
  const lote = await tx.repasseCaptador.findUniqueOrThrow({
    where: { id },
    select: { status: true, valorTotalCentavos: true },
  });
  if (lote.status !== "aberto") {
    throw erroHttp(409, lote.status === "pago" ? "Este repasse já foi pago." : "Este repasse já foi cancelado.");
  }
  return lote;
}

export async function pagarRepasseCaptador(
  tx: Tx,
  d: {
    id: string;
    adminId: string;
    referenciaPagamento: string;
    observacao: string | null;
    /** Valor que o admin viu na tela: um estorno no meio do caminho muda o lote. */
    valorEsperadoCentavos?: number;
  },
  agora: Date = new Date(),
): Promise<RepasseCaptadorDTO> {
  const lote = await travarLoteAberto(tx, d.id);
  if (d.valorEsperadoCentavos !== undefined && d.valorEsperadoCentavos !== lote.valorTotalCentavos) {
    throw erroHttp(409, "O valor deste repasse mudou porque houve estorno. Atualize a tela e confira antes de pagar.");
  }
  await tx.repasseCaptador.update({
    where: { id: d.id },
    data: {
      status: "pago",
      pagoEm: agora,
      pagoPorId: d.adminId,
      comprovanteRef: d.referenciaPagamento,
      observacao: d.observacao,
    },
  });
  await tx.comissaoCaptador.updateMany({
    where: { repasseCaptadorId: d.id, status: "confirmada" },
    data: { status: "paga", pagaEm: agora },
  });
  return lerRepasse(tx, d.id);
}

/** Cancela o lote aberto; as comissões voltam a ficar livres para outro lote. */
export async function cancelarRepasseCaptador(
  tx: Tx,
  d: { id: string; observacao: string | null },
  agora: Date = new Date(),
): Promise<RepasseCaptadorDTO> {
  await travarLoteAberto(tx, d.id);
  await tx.comissaoCaptador.updateMany({
    where: { repasseCaptadorId: d.id, status: "confirmada" },
    data: { repasseCaptadorId: null },
  });
  await tx.repasseCaptador.update({
    where: { id: d.id },
    data: { status: "cancelado", canceladoEm: agora, ...(d.observacao ? { observacao: d.observacao } : {}) },
  });
  return lerRepasse(tx, d.id);
}
