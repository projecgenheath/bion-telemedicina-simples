import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel, registrarAudit } from "@/lib/server/auth";
import { ok, falha } from "@/lib/server/http";
import {
  competenciaPadraoParaFechar,
  fecharRepasse,
  previaDoDia,
} from "@/lib/server/repasse";

const STATUS_FILTRO = ["fechado", "pago"];
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const LIMITE = 200;

/**
 * GET /api/admin/repasses
 *   ?status=fechado (padrão) | pago | todos
 *   ?de=AAAA-MM-DD&ate=AAAA-MM-DD  (competência)
 *   ?medicoId=...
 *   ?previa=1  → em vez da lista, a prévia de hoje de cada médico
 * Só ADMIN. Traz o CNPJ do médico. Sem PIX: o repasse é só pelo Stripe, e esta
 * rota não devolve chave, titular nem comprovante.
 */
export async function GET(req: NextRequest) {
  try {
    await exigirPapel("ADMIN");
    const sp = req.nextUrl.searchParams;
    const agora = new Date();
    const medicoId = sp.get("medicoId") || undefined;

    if (sp.get("previa") === "1") {
      const medicos = await db.user.findMany({
        where: { role: "MEDICO", ...(medicoId ? { id: medicoId } : {}) },
        select: {
          id: true,
          nome: true,
          perfilMedico: { select: { cnpj: true } },
        },
        orderBy: { nome: "asc" },
      });
      const previas: Record<string, unknown>[] = [];
      for (const m of medicos) {
        const p = await previaDoDia(m.id, agora);
        if (p.itens.length === 0 && p.ajustes.length === 0) continue;
        previas.push({
          medicoId: m.id,
          medico: m.nome,
          cnpj: m.perfilMedico?.cnpj || null,
          competencia: p.competencia,
          corte: p.corte,
          itens: p.itens.length,
          totais: p.totais,
          ajustesPendentesRestantesCentavos: p.ajustesPendentesRestantesCentavos,
        });
      }
      return ok({ competenciaPadraoParaFechar: competenciaPadraoParaFechar(agora), previas });
    }

    const pedido = sp.get("status") ?? "fechado";
    const status = pedido === "todos" ? undefined : STATUS_FILTRO.includes(pedido) ? pedido : "fechado";
    const de = sp.get("de");
    const ate = sp.get("ate");
    const competencia = {
      ...(de && DIA.test(de) ? { gte: de } : {}),
      ...(ate && DIA.test(ate) ? { lte: ate } : {}),
    };
    const where = {
      ...(status ? { status } : {}),
      ...(medicoId ? { medicoId } : {}),
      ...(Object.keys(competencia).length ? { competencia } : {}),
    };

    const [total, soma, rows] = await Promise.all([
      db.repasse.count({ where }),
      db.repasse.aggregate({ where, _sum: { liquidoCentavos: true } }),
      db.repasse.findMany({
        where,
        orderBy: [{ competencia: status === "fechado" ? "asc" : "desc" }, { medicoId: "asc" }],
        take: LIMITE,
        include: {
          _count: { select: { itens: true } },
          pagoPor: { select: { nome: true } },
          medico: {
            select: { nome: true, perfilMedico: { select: { cnpj: true } } },
          },
        },
      }),
    ]);

    return ok({
      total,
      totalLiquidoCentavos: soma._sum.liquidoCentavos ?? 0,
      competenciaPadraoParaFechar: competenciaPadraoParaFechar(agora),
      repasses: rows.map((r) => ({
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
        itens: r._count.itens,
        fechadoEm: r.fechadoEm?.toISOString() ?? null,
        pagoEm: r.pagoEm?.toISOString() ?? null,
        pagoPor: r.pagoPor?.nome ?? null,
      })),
    });
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * POST /api/admin/repasses  { competencia?: "AAAA-MM-DD", medicoId?: string }
 * "Fechar agora". Sem competência: hoje se já passou das 23:00 (SP), senão
 * ontem. O que ficar elegível depois do fechamento entra no repasse do dia
 * seguinte (o repasse é único por médico e dia).
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await exigirPapel("ADMIN");
    // Auditoria admin 09/11: corpo JSON `null` (ou não objeto) virava 500, e
    // um medicoId que não é de médico "fechava" com 200 e sem_itens.
    const bruto: unknown = await req.json().catch(() => null);
    const body = (bruto && typeof bruto === "object" ? bruto : {}) as { competencia?: unknown; medicoId?: unknown };
    const agora = new Date();
    const dia = typeof body.competencia === "string" && body.competencia ? body.competencia : competenciaPadraoParaFechar(agora);
    const medicoIds = typeof body.medicoId === "string" && body.medicoId ? [body.medicoId] : undefined;
    if (medicoIds) {
      const medico = await db.user.findFirst({ where: { id: medicoIds[0], role: "MEDICO" }, select: { id: true } });
      if (!medico) return Response.json({ erro: "Médico não encontrado." }, { status: 404 });
    }
    const r = await fecharRepasse(dia, { agora, medicoIds });
    const fechados = r.resultados.filter((x) => x.situacao === "fechado").length;
    const erros = r.resultados.filter((x) => x.situacao === "erro").length;
    await registrarAudit(admin, {
      acao: "repasse_fechado_manual",
      categoria: "financeiro",
      severidade: erros ? "warning" : "info",
      entidade: "Repasse",
      detalhes: JSON.stringify({ competencia: dia, fechados, erros, medicoId: medicoIds?.[0] ?? null }),
    });
    return ok(r);
  } catch (erro) {
    return falha(erro);
  }
}
