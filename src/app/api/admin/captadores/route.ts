import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { falha } from "@/lib/server/http";
import { mascararCpfCaptador } from "@/lib/server/captador-acesso";
import { ehStatusPerfilCaptador } from "@/lib/captadores-validacao";

/**
 * GET /api/admin/captadores — lista captadores para revisão/gestão no painel Admin.
 * Filtros: ?status=pendente|aprovado|rejeitado|suspenso|todos & ?busca=texto
 * Nunca retorna cpfCifrado nem cpfHash (apenas cpfMascarado via LGPD).
 */
export async function GET(req: NextRequest) {
  try {
    await exigirPapel("ADMIN");

    const statusParam = (req.nextUrl.searchParams.get("status") ?? "todos").trim().toLowerCase();
    const buscaParam = (req.nextUrl.searchParams.get("busca") ?? "").trim();

    const filtroStatus =
      statusParam && statusParam !== "todos" && ehStatusPerfilCaptador(statusParam)
        ? statusParam
        : undefined;

    const where = {
      ...(filtroStatus ? { status: filtroStatus } : {}),
      ...(buscaParam
        ? {
            OR: [
              { nomeExibicao: { contains: buscaParam, mode: "insensitive" as const } },
              { slug: { contains: buscaParam, mode: "insensitive" as const } },
              { usuario: { nome: { contains: buscaParam, mode: "insensitive" as const } } },
              { usuario: { email: { contains: buscaParam, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [grupos, linhas] = await Promise.all([
      db.perfilCaptador.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      db.perfilCaptador.findMany({
        where,
        orderBy: [{ criadoEm: "desc" }],
        select: {
          id: true,
          usuarioId: true,
          status: true,
          slug: true,
          nomeExibicao: true,
          telefoneContato: true,
          cpfCifrado: true,
          tipoChavePix: true,
          chavePix: true,
          motivoStatus: true,
          aprovadoEm: true,
          rejeitadoEm: true,
          suspensoEm: true,
          criadoEm: true,
          atualizadoEm: true,
          usuario: {
            select: {
              id: true,
              nome: true,
              email: true,
              status: true,
            },
          },
          aprovadoPor: {
            select: {
              id: true,
              nome: true,
            },
          },
        },
      }),
    ]);

    const contadores = {
      pendente: 0,
      aprovado: 0,
      rejeitado: 0,
      suspenso: 0,
      total: 0,
    };
    for (const g of grupos) {
      if (ehStatusPerfilCaptador(g.status)) {
        contadores[g.status] = g._count._all;
      }
      contadores.total += g._count._all;
    }

    const captadores = linhas.map((c) => ({
      id: c.id,
      usuarioId: c.usuarioId,
      status: c.status,
      slug: c.slug,
      nomeExibicao: c.nomeExibicao,
      email: c.usuario.email,
      telefoneContato: c.telefoneContato,
      cpfMascarado: mascararCpfCaptador(c.usuarioId, c.cpfCifrado),
      tipoChavePix: c.tipoChavePix,
      chavePix: c.chavePix,
      motivoStatus: c.motivoStatus,
      aprovadoPor: c.aprovadoPor ? { id: c.aprovadoPor.id, nome: c.aprovadoPor.nome } : null,
      aprovadoEm: c.aprovadoEm,
      rejeitadoEm: c.rejeitadoEm,
      suspensoEm: c.suspensoEm,
      criadoEm: c.criadoEm,
      atualizadoEm: c.atualizadoEm,
    }));

    return NextResponse.json(
      { captadores, contadores },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (erro) {
    return falha(erro);
  }
}
