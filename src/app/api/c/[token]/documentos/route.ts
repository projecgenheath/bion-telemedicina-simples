import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { corteDocumentosRecentes, documentoLiberadoNoLink, TIPOS_DOCUMENTO_LINK } from "@/lib/acesso-paciente-link";
import { exigirSessaoDoLink, rotaDoLink } from "@/lib/server/acesso-paciente-link";

export const dynamic = "force-dynamic";

/** GET /api/c/[token]/documentos — receitas e atestados RECENTES desta consulta (sem o conteúdo). */
export const GET = rotaDoLink(async (_req, { token }) => {
  const { consulta } = await exigirSessaoDoLink(token);
  const docs = await db.documento.findMany({
    where: {
      consultaId: consulta.id,
      pacienteId: consulta.pacienteId,
      tipo: { in: [...TIPOS_DOCUMENTO_LINK] },
      createdAt: { gte: corteDocumentosRecentes() },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, tipo: true, titulo: true, status: true, createdAt: true, consultaId: true, pacienteId: true },
  });
  return NextResponse.json({
    documentos: docs
      .filter((d) => documentoLiberadoNoLink(d, consulta))
      .map((d) => ({
        id: d.id,
        tipo: d.tipo,
        titulo: d.titulo,
        cancelado: d.status === "cancelado",
        criadoEm: d.createdAt.toISOString(),
      })),
  });
});
