import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { falha, ok } from "@/lib/server/http";
import { foraDemo } from "@/lib/contas-demo";
import { agruparAquisicao, type RegistroAquisicao } from "@/lib/aquisicao/relatorio";

export const dynamic = "force-dynamic";

const DIAS: Record<string, number> = { "7": 7, "30": 30, "90": 90 };
const TETO = 5000;

/**
 * GET /api/admin/aquisicao?periodo=7|30|90|todos
 *
 * Cadastros por campanha (só de quem aceitou a medição), quantos já pagaram e
 * a receita da coorte. Não usa a carga de 500 do navegador.
 */
export async function GET(req: NextRequest) {
  try {
    await exigirPapel("ADMIN");
    const pedido = req.nextUrl.searchParams.get("periodo") || "30";
    const dias = DIAS[pedido];
    const desde = dias ? new Date(Date.now() - dias * 86_400_000) : null;

    const origens = await db.origemAquisicao.findMany({
      where: {
        ...(desde ? { criadoEm: { gte: desde } } : {}),
        usuario: { is: { role: "PACIENTE", ...foraDemo() } },
      },
      select: {
        campanha: true,
        origem: true,
        midia: true,
        criadoEm: true,
        usuario: {
          select: {
            consultasComoPaciente: {
              where: { pago: true },
              select: { valor: true },
            },
          },
        },
      },
      orderBy: { criadoEm: "desc" },
      take: TETO,
    });

    const registros: RegistroAquisicao[] = origens.map((o) => {
      const pagas = o.usuario.consultasComoPaciente;
      return {
        campanha: o.campanha,
        origem: o.origem,
        midia: o.midia,
        criadoEm: o.criadoEm.getTime(),
        consultasPagas: pagas.length,
        receita: pagas.reduce((soma, c) => soma + (Number.isFinite(c.valor) ? c.valor : 0), 0),
      };
    });

    return ok({
      periodo: dias ? String(dias) : "todos",
      ...agruparAquisicao(registros),
      truncado: origens.length >= TETO,
    });
  } catch (erro) {
    return falha(erro);
  }
}