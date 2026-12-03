import { db } from "@/lib/db";

/** Receita e atestado têm regra própria; exames seguem só o vínculo de consulta. */
export const TIPOS_DOCUMENTO_RESTRITOS = new Set(["receita", "atestado"]);

export const ERRO_EMISSAO_SEM_CONSULTA_INICIADA =
  "Receita e atestado só podem ser emitidos depois que a consulta começou, na renovação de receita ou em conversa por mensagem com o paciente. Consulta futura ou cancelada não basta.";

/** Consulta que "já começou ou terminou": não cancelada e (início já passou ou concluída). */
export function whereConsultaIniciadaOuConcluida(medicoId: string, pacienteId: string, agora: Date) {
  return {
    medicoId,
    pacienteId,
    status: { not: "cancelada" },
    OR: [{ dataInicio: { lte: agora } }, { status: "concluida" }],
  };
}

export type AutorizacaoEmissao = { ok: true; via: "consulta" | "mensagem" } | { ok: false };

/**
 * Decide, no servidor, se o médico pode emitir receita/atestado ao paciente:
 *  1. existe consulta deste médico com este paciente já iniciada ou concluída
 *     (a `consultaId` do cliente NÃO autoriza sozinha: se for futura/cancelada
 *     conta como nada; outra consulta iniciada ainda libera);
 *  2. ou o PACIENTE já mandou mensagem a este médico no app. Mensagem escrita
 *     pelo próprio médico não conta (ele poderia criá-la para se autorizar).
 * A renovação oficial não passa por aqui (POST /api/medico/renovacoes/[id]/responder).
 */
export async function autorizarEmissaoReceitaAtestado(medicoId: string, pacienteId: string, agora = new Date()): Promise<AutorizacaoEmissao> {
  const iniciada = await db.consulta.findFirst({ where: whereConsultaIniciadaOuConcluida(medicoId, pacienteId, agora), select: { id: true } });
  if (iniciada) return { ok: true, via: "consulta" };
  const msg = await db.mensagem.findFirst({ where: { deId: pacienteId, paraId: medicoId }, select: { id: true } });
  if (msg) return { ok: true, via: "mensagem" };
  return { ok: false };
}
