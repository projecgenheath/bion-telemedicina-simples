import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { falha, ok } from "@/lib/server/http";
import { agruparVisitas, inicioDoPeriodo, periodoDeVisitas } from "@/lib/visitas-logica";

export const dynamic = "force-dynamic";

/** Teto de linhas lidas por consulta: a leitura e agregada, nao lista pessoas. */
const TETO = 20_000;

/**
 * GET /api/admin/visitas?periodo=7|30|90
 *
 * Visitas da landing por campanha e por origem. Sem identificador de visitante:
 * o mesmo numero nao permite separar quem visitou, so de onde veio.
 */
export async function GET(req: NextRequest) {
  try {
    await exigirPapel("ADMIN");

    const periodo = periodoDeVisitas(req.nextUrl.searchParams.get("periodo"));
    const desde = inicioDoPeriodo(periodo);

    const [total, linhas] = await Promise.all([
      db.visitaLanding.count({ where: { criadoEm: { gte: desde } } }),
      db.visitaLanding.findMany({
        where: { criadoEm: { gte: desde } },
        select: { criadoEm: true, origem: true, campanha: true },
        orderBy: { criadoEm: "desc" },
        take: TETO,
      }),
    ]);

    const grupos = agruparVisitas(linhas, desde);

    return ok({
      periodo,
      desde: desde.toISOString(),
      total,
      porCampanha: grupos.porCampanha,
      porOrigem: grupos.porOrigem,
      truncado: total > linhas.length,
    });
  } catch (erro) {
    return falha(erro);
  }
}
