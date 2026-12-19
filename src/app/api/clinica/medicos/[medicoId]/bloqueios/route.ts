import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirUsuarioClinica } from "@/lib/server/clinica-acesso";
import {
  dateParaDiaIso,
  diaParaDate,
  limparMotivo,
  OPCOES_TX_TRAVA,
  travarDiaIso,
  validarDiaBloqueio,
} from "@/lib/server/bloqueio-agenda";
import { falha, lerCorpoJson, ok } from "@/lib/server/http";

/** POST /api/clinica/medicos/[medicoId]/bloqueios — bloqueia uma data na agenda do médico vinculado. */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ medicoId: string }> },
) {
  try {
    const { usuario, clinica } = await exigirUsuarioClinica();
    const { medicoId } = await context.params;
    const vinculo = await db.clinicaMedico.findUnique({
      where: { clinicaId_medicoId: { clinicaId: clinica.id, medicoId } },
    });
    if (!vinculo) {
      return Response.json({ erro: "Médico não vinculado à sua clínica." }, { status: 404 });
    }

    const body = (await lerCorpoJson(req)) as Record<string, unknown>;
    const diaRes = validarDiaBloqueio(body?.dia);
    if (!diaRes.ok) {
      return Response.json({ erro: diaRes.erro }, { status: 400 });
    }
    const motivoRes = limparMotivo(body?.motivo);
    if (!motivoRes.ok) {
      return Response.json({ erro: motivoRes.erro }, { status: 400 });
    }

    const bloqueio = await db.$transaction(async (tx) => {
      await travarDiaIso(tx, medicoId, diaRes.valor.dia);
      const diaDate = diaParaDate(diaRes.valor.dia);
      return tx.bloqueioAgenda.upsert({
        where: { medicoId_dia: { medicoId, dia: diaDate } },
        create: { medicoId, dia: diaDate, motivo: motivoRes.valor },
        update: { motivo: motivoRes.valor },
      });
    }, OPCOES_TX_TRAVA);

    await registrarAudit(usuario, {
      acao: "CLINICA_BLOQUEIO_CRIADO",
      categoria: "consulta",
      entidade: "bloqueio_agenda",
      entidadeId: bloqueio.id,
      detalhes: `Clínica ${clinica.id} bloqueou dia ${diaRes.valor.dia} do médico ${medicoId}`,
    });

    return ok({
      bloqueio: {
        id: bloqueio.id,
        dia: dateParaDiaIso(bloqueio.dia),
        motivo: bloqueio.motivo,
      },
    });
  } catch (erro) {
    return falha(erro);
  }
}

/** DELETE /api/clinica/medicos/[medicoId]/bloqueios?dia=YYYY-MM-DD — remove bloqueio de data. */
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ medicoId: string }> },
) {
  try {
    const { usuario, clinica } = await exigirUsuarioClinica();
    const { medicoId } = await context.params;
    const vinculo = await db.clinicaMedico.findUnique({
      where: { clinicaId_medicoId: { clinicaId: clinica.id, medicoId } },
    });
    if (!vinculo) {
      return Response.json({ erro: "Médico não vinculado à sua clínica." }, { status: 404 });
    }

    let dia = req.nextUrl.searchParams.get("dia") ?? "";
    if (!dia) {
      const body = (await lerCorpoJson(req).catch(() => ({}))) as Record<string, unknown>;
      dia = typeof body?.dia === "string" ? body.dia.trim() : "";
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) {
      return Response.json({ erro: "Informe o parâmetro dia no formato AAAA-MM-DD." }, { status: 400 });
    }

    await db.bloqueioAgenda.deleteMany({
      where: { medicoId, dia: diaParaDate(dia) },
    });

    await registrarAudit(usuario, {
      acao: "CLINICA_BLOQUEIO_REMOVIDO",
      categoria: "consulta",
      entidade: "bloqueio_agenda",
      detalhes: `Clínica ${clinica.id} desbloqueou dia ${dia} do médico ${medicoId}`,
    });

    return ok({ ok: true, dia });
  } catch (erro) {
    return falha(erro);
  }
}
