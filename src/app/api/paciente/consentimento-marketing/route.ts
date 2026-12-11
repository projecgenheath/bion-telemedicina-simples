import { db } from "@/lib/db";
import { exigirPapel, registrarAudit } from "@/lib/server/auth";
import { ok, falha } from "@/lib/server/http";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { VERSAO_CONSENTIMENTO } from "@/lib/aquisicao/consentimento";
import { atualizarConsentimentoMarketing, lerOrigemDoCorpo } from "@/lib/server/aquisicao";

/**
 * Consentimento de MEDIÇÃO DE ANÚNCIOS (pixel/API de Conversões da Meta).
 * Separado do opt-in de novidades/ofertas. GET: estado no banco —
 * POST { aceito, versao, origem? }: liga/desliga — nunca recebe dado de saúde.
 */
export async function GET() {
  try {
    const usuario = await exigirPapel("PACIENTE");
    const r = await db.origemAquisicao.findUnique({
      where: { usuarioId: usuario.id },
      select: { consentimentoMarketing: true, consentimentoEm: true, campanha: true, origem: true },
    });
    return ok({
      aceito: r?.consentimentoMarketing === true,
      em: r?.consentimentoEm?.toISOString() ?? null,
      campanha: r?.campanha ?? null,
      origem: r?.origem ?? null,
      versao: VERSAO_CONSENTIMENTO,
    });
  } catch (erro) {
    return falha(erro);
  }
}

export async function POST(req: Request) {
  try {
    const usuario = await exigirPapel("PACIENTE");
    const b = (await req.json().catch(() => null)) as {
      aceito?: unknown;
      versao?: unknown;
      origem?: unknown;
    } | null;
    if (typeof b?.aceito !== "boolean") {
      return Response.json({ erro: "Informe aceito: true ou false." }, { status: 400 });
    }
    if (b.aceito && b.versao !== VERSAO_CONSENTIMENTO) {
      return Response.json(
        { erro: "Aviso desatualizado. Recarregue a página.", versao: VERSAO_CONSENTIMENTO },
        { status: 409 },
      );
    }
    await atualizarConsentimentoMarketing({
      usuarioId: usuario.id,
      aceito: b.aceito,
      origem: lerOrigemDoCorpo(b.origem),
      consentimentoVersao: VERSAO_CONSENTIMENTO,
    });
    await registrarAudit(usuarioSemNome(usuario), {
      acao: b.aceito ? "CONSENTIMENTO_MARKETING_MEDICAO_ACEITO" : "CONSENTIMENTO_MARKETING_MEDICAO_REVOGADO",
      categoria: "consentimento",
      entidade: "origemAquisicao",
      entidadeId: usuario.id,
      detalhes: `Medição de anúncios (Meta) ${b.aceito ? "aceita" : "revogada"} — versão ${VERSAO_CONSENTIMENTO}`,
    });
    return ok({ aceito: b.aceito, versao: VERSAO_CONSENTIMENTO });
  } catch (erro) {
    return falha(erro);
  }
}