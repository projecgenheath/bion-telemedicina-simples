import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { ok, falha } from "@/lib/server/http";

type Ctx = { params: Promise<{ id: string }> };

/** GET: detalhe do repasse com itens e descontos. Só ADMIN. Sem chave PIX nem comprovante (repasse é só pelo Stripe). */
export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    await exigirPapel("ADMIN");
    const { id } = await ctx.params;
    const r = await db.repasse.findUnique({
      where: { id },
      include: {
        pagoPor: { select: { nome: true } },
        medico: { select: { nome: true, perfilMedico: { select: { cnpj: true } } } },
        itens: {
          orderBy: { criadoEm: "asc" },
          include: {
            consulta: { select: { dataInicio: true, especialidade: true, status: true, paciente: { select: { nome: true } } } },
            pedidoRenovacao: { select: { status: true, respondidoEm: true, criadoEm: true, paciente: { select: { nome: true } } } },
          },
        },
        ajustes: {
          orderBy: { criadoEm: "asc" },
          include: { reembolso: { select: { pagamento: { select: { pedidoRenovacao: { select: { id: true } } } } } } },
        },
      },
    });
    if (!r) return Response.json({ erro: "Repasse não encontrado." }, { status: 404 });

    return ok({
      repasse: {
        id: r.id,
        medicoId: r.medicoId,
        medico: r.medico.nome,
        cnpj: r.medico.perfilMedico?.cnpj || null,
        competencia: r.competencia,
        status: r.status,
        brutoCentavos: r.brutoCentavos,
        comissaoCentavos: r.comissaoCentavos,
        taxasCentavos: r.taxasCentavos,
        reembolsosCentavos: r.reembolsosCentavos,
        multasCentavos: r.multasCentavos,
        ajustesCentavos: r.ajustesCentavos,
        liquidoCentavos: r.liquidoCentavos,
        fechadoEm: r.fechadoEm?.toISOString() ?? null,
        pagoEm: r.pagoEm?.toISOString() ?? null,
        pagoPor: r.pagoPor?.nome ?? null,
        itens: r.itens.map((i) => ({
          id: i.id,
          tipo: i.tipo,
          consultaId: i.consultaId,
          remarcacaoId: i.remarcacaoId,
          pedidoRenovacaoId: i.pedidoRenovacaoId,
          // Item 'renovacao' (só mensagem) não tem consulta: usa o pedido.
          dataConsulta: (i.consulta?.dataInicio ?? i.pedidoRenovacao?.respondidoEm ?? i.pedidoRenovacao?.criadoEm ?? i.criadoEm).toISOString(),
          especialidade: i.consulta?.especialidade ?? "Renovação de receita",
          statusConsulta: i.consulta?.status ?? i.pedidoRenovacao?.status ?? "",
          paciente: i.consulta?.paciente.nome ?? i.pedidoRenovacao?.paciente.nome ?? "",
          brutoCentavos: i.brutoCentavos,
          comissaoCentavos: i.comissaoCentavos,
          taxasCentavos: i.taxasCentavos,
          reembolsosCentavos: i.reembolsosCentavos,
          multasCentavos: i.multasCentavos,
          liquidoCentavos: i.liquidoCentavos,
        })),
        ajustes: r.ajustes.map((a) => ({
          id: a.id,
          motivo: a.motivo,
          consultaId: a.consultaId,
          reembolsoId: a.reembolsoId,
          renovacao: !!a.reembolso?.pagamento?.pedidoRenovacao,
          valorCentavos: a.valorCentavos,
          valorAplicadoCentavos: a.valorAplicadoCentavos,
          criadoEm: a.criadoEm.toISOString(),
        })),
      },
    });
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * PATCH: descontinuado. Não há mais pagamento de repasse por PIX com
 * comprovante: o médico recebe só pelo Stripe. Nada é gravado nem enviado
 * ao Storage. (As colunas antigas do banco ficam como estão.)
 */
export async function PATCH(_req: NextRequest, _ctx: Ctx) {
  try {
    await exigirPapel("ADMIN");
    return Response.json(
      { erro: "Repasse por PIX com comprovante foi descontinuado. O pagamento ao médico é feito só pelo Stripe." },
      { status: 410 },
    );
  } catch (erro) {
    return falha(erro);
  }
}
