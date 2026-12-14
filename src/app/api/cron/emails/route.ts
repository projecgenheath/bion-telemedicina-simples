import { NextRequest } from "next/server";
import { ok, falha } from "@/lib/server/http";
import { autorizadoCron } from "@/lib/server/toque";
import { rodarEmailsAgendados } from "@/lib/server/emails-agendados";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/**
 * A cada minuto (pg_cron): lembrete 24 h do médico sem agenda/preço
 * e aviso ao paciente ~30 min antes da consulta. Protegido por CRON_SECRET.
 */
async function executar(req: NextRequest) {
  try {
    const ok_ = autorizadoCron(req);
    if (ok_ === null) return Response.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
    if (!ok_) return Response.json({ erro: "Não autorizado." }, { status: 401 });
    return ok(await rodarEmailsAgendados(new Date()));
  } catch (erro) {
    return falha(erro);
  }
}

export const GET = executar;
export const POST = executar;
