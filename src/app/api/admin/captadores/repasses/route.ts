import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel, registrarAudit } from "@/lib/server/auth";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { OPCOES_TX_TRAVA } from "@/lib/server/bloqueio-agenda";
import { criarRepasseCaptador, listarRepassesCaptador, saldosCaptadores } from "@/lib/server/captador-repasses";
import { corpoObjeto, falha, lerCorpoJson, textoDoCorpo } from "@/lib/server/http";
import { STATUS_REPASSE_CAPTADOR } from "@/lib/captadores-modelo";

const SEM_CACHE = { "Cache-Control": "no-store" };

function falhaSemCache(erro: unknown) {
  const res = falha(erro);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * GET /api/admin/captadores/repasses — lotes (?status=aberto|pago|cancelado|todos
 * & ?captadorId=) e saldo de comissões livres por captador.
 */
export async function GET(req: NextRequest) {
  try {
    await exigirPapel("ADMIN");
    const statusParam = (req.nextUrl.searchParams.get("status") ?? "todos").trim();
    const captadorId = (req.nextUrl.searchParams.get("captadorId") ?? "").trim() || undefined;
    const status = STATUS_REPASSE_CAPTADOR.find((s) => s === statusParam);
    if (!status && statusParam !== "todos") {
      return NextResponse.json({ erro: "Status de repasse inválido." }, { status: 400, headers: SEM_CACHE });
    }
    const [repasses, saldos] = await Promise.all([
      listarRepassesCaptador(db, { status, captadorId }),
      saldosCaptadores(db, captadorId),
    ]);
    return NextResponse.json({ repasses, saldos }, { headers: SEM_CACHE });
  } catch (erro) {
    return falhaSemCache(erro);
  }
}

/** POST /api/admin/captadores/repasses — gera o lote do captador. Corpo: { captadorId }. */
export async function POST(req: NextRequest) {
  try {
    const admin = await exigirPapel("ADMIN");
    const captadorId = textoDoCorpo(corpoObjeto(await lerCorpoJson(req))?.captadorId)?.trim();
    if (!captadorId) {
      return NextResponse.json({ erro: "Informe o captador.", campo: "captadorId" }, { status: 400, headers: SEM_CACHE });
    }
    const repasse = await db.$transaction((tx) => criarRepasseCaptador(tx, { captadorId, adminId: admin.id }), OPCOES_TX_TRAVA);
    await registrarAudit(usuarioSemNome(admin), {
      acao: "CAPTADOR_REPASSE_GERADO",
      categoria: "pagamento",
      entidade: "repasse_captador",
      entidadeId: repasse.id,
      detalhes: `Captador ${captadorId}: ${repasse.valorTotalCentavos} centavos, ${repasse.quantidadeConsultas} consulta(s)`,
    });
    return NextResponse.json({ repasse }, { status: 201, headers: SEM_CACHE });
  } catch (erro) {
    return falhaSemCache(erro);
  }
}
