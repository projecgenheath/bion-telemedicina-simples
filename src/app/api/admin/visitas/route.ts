import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { falha, ok } from "@/lib/server/http";
import {
  agruparVisitas,
  inicioDoPeriodo,
  perfisDaContagem,
  periodoDeVisitas,
} from "@/lib/visitas-logica";

export const dynamic = "force-dynamic";

/** Teto de linhas lidas por consulta: a leitura e agregada, nao lista pessoas. */
const TETO = 20_000;
/** Teto de perfis no relatorio, para a resposta nao crescer sem limite. */
const TETO_PERFIS = 50;

/**
 * GET /api/admin/visitas?periodo=7|30|90
 *
 * Visitas por campanha, por origem e por perfil publico de medico. Sem
 * identificador de visitante: o mesmo numero nao permite separar quem visitou,
 * so de onde veio e qual pagina publica.
 *
 * `total` conta todas as visitas (o aceite atualiza a mesma linha, nunca cria
 * outra) e `atribuidas` conta as que terminaram com hash do `fbclid`.
 */
export async function GET(req: NextRequest) {
  try {
    await exigirPapel("ADMIN");

    const periodo = periodoDeVisitas(req.nextUrl.searchParams.get("periodo"));
    const desde = inicioDoPeriodo(periodo);

    const [total, atribuidas, linhas] = await Promise.all([
      db.visitaLanding.count({ where: { criadoEm: { gte: desde } } }),
      db.visitaLanding.count({
        where: { criadoEm: { gte: desde }, fbclidHash: { not: null } },
      }),
      db.visitaLanding.findMany({
        where: { criadoEm: { gte: desde } },
        select: { criadoEm: true, origem: true, campanha: true, pagina: true },
        orderBy: { criadoEm: "desc" },
        take: TETO,
      }),
    ]);

    const grupos = agruparVisitas(linhas, desde);

    // Nome do medico e dado publico (esta na pagina dele); o relatorio so mostra
    // contagem por perfil, nunca quem visitou.
    const ids = perfisDaContagem(grupos.porPagina, TETO_PERFIS);
    const perfis = ids.length
      ? await db.perfilMedico.findMany({
          where: { id: { in: ids } },
          select: { id: true, user: { select: { nome: true } } },
        })
      : [];
    const nomePorId = new Map(perfis.map((p) => [p.id, p.user?.nome ?? null]));

    return ok({
      periodo,
      desde: desde.toISOString(),
      total,
      atribuidas,
      porCampanha: grupos.porCampanha,
      porOrigem: grupos.porOrigem,
      porPerfil: grupos.porPagina
        .filter((p) => p.pagina.startsWith("/p/"))
        .slice(0, TETO_PERFIS)
        .map((p) => ({
          perfilId: p.pagina.slice(3),
          nome: nomePorId.get(p.pagina.slice(3)) ?? null,
          visitas: p.visitas,
        })),
      porPagina: grupos.porPagina.filter((p) => !p.pagina.startsWith("/p/")),
      truncado: total > linhas.length,
    });
  } catch (erro) {
    return falha(erro);
  }
}
