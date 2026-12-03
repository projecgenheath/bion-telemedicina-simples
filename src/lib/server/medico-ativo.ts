import "server-only";
import { db } from "@/lib/db";
import { ERRO_MEDICO_INDISPONIVEL, medicoPodeAtender } from "@/lib/anonimizar-medico-logica";

/**
 * Conta do médico ativa? Exige User.status "ativo" E PerfilMedico.status
 * "ativo" (pendente, suspenso e arquivado não passam), mesma regra de
 * medicoPodeAtender / conferirMedicoAtivoNaTransacao. O getSessao só barra
 * User.status; o perfil precisa ser conferido aqui.
 */
export async function medicoEstaAtivo(medicoId: string): Promise<boolean> {
  const u = await db.user.findUnique({
    where: { id: medicoId },
    select: { status: true, email: true, role: true, perfilMedico: { select: { status: true } } },
  });
  if (!u || u.role !== "MEDICO") return false;
  return medicoPodeAtender({ userStatus: u.status, perfilStatus: u.perfilMedico?.status ?? null, email: u.email });
}

/** Resposta 403 padrão para médico inativo (ou null quando está ativo). */
export async function recusarMedicoInativo(medicoId: string): Promise<Response | null> {
  if (await medicoEstaAtivo(medicoId)) return null;
  return Response.json({ erro: ERRO_MEDICO_INDISPONIVEL, codigo: "medico_inativo" }, { status: 403 });
}
