import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel, registrarAudit } from "@/lib/server/auth";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { OPCOES_TX_TRAVA } from "@/lib/server/bloqueio-agenda";
import { cancelarRepasseCaptador, pagarRepasseCaptador } from "@/lib/server/captador-repasses";
import { corpoObjeto, falha, lerCorpoJson } from "@/lib/server/http";
import { validarAcaoRepasse } from "@/lib/captador-repasses";

const SEM_CACHE = { "Cache-Control": "no-store" };

/**
 * PATCH /api/admin/captadores/repasses/[id] — só para lote aberto.
 *  { acao: "marcar_pago", referenciaPagamento, observacao?, valorEsperadoCentavos? }
 *  { acao: "cancelar", observacao? }
 */
export async function PATCH(req: NextRequest, contexto: { params: Promise<{ id: string }> }) {
  try {
    const admin = await exigirPapel("ADMIN");
    const { id } = await contexto.params;
    const corpo = corpoObjeto(await lerCorpoJson(req));
    if (!corpo) {
      return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400, headers: SEM_CACHE });
    }
    const validado = validarAcaoRepasse(corpo);
    if (!validado.ok) {
      return NextResponse.json({ erro: validado.erro, campo: validado.campo }, { status: 400, headers: SEM_CACHE });
    }
    const v = validado.valor;
    const repasse = await db.$transaction(
      (tx) =>
        v.acao === "marcar_pago"
          ? pagarRepasseCaptador(tx, {
              id,
              adminId: admin.id,
              referenciaPagamento: v.referenciaPagamento,
              observacao: v.observacao,
              valorEsperadoCentavos: v.valorEsperadoCentavos,
            })
          : cancelarRepasseCaptador(tx, { id, observacao: v.observacao }),
      OPCOES_TX_TRAVA,
    );
    await registrarAudit(usuarioSemNome(admin), {
      acao: v.acao === "marcar_pago" ? "CAPTADOR_REPASSE_PAGO" : "CAPTADOR_REPASSE_CANCELADO",
      categoria: "pagamento",
      entidade: "repasse_captador",
      entidadeId: repasse.id,
      detalhes: `Captador ${repasse.captadorId}: ${repasse.valorTotalCentavos} centavos, ${repasse.quantidadeConsultas} consulta(s)`,
    });
    return NextResponse.json({ repasse }, { headers: SEM_CACHE });
  } catch (erro) {
    const res = falha(erro);
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
}
