import "server-only";
import { db } from "@/lib/db";
import { CONSULTA_ABRE_HISTORICO } from "@/lib/vinculo-medico-paciente-logica";

export { CONSULTA_ABRE_HISTORICO, consultaAbreHistorico } from "@/lib/vinculo-medico-paciente-logica";

/** Pacientes com quem o médico tem/teve consulta PAGA e não cancelada. */
export async function idsPacientesVinculados(medicoId: string): Promise<string[]> {
  const rows = await db.consulta.findMany({
    where: { medicoId, ...CONSULTA_ABRE_HISTORICO },
    select: { pacienteId: true },
    distinct: ["pacienteId"],
  });
  return rows.map((r) => r.pacienteId);
}

/** O médico tem consulta paga e não cancelada com este paciente? */
export async function medicoVinculadoAoPaciente(medicoId: string, pacienteId: string): Promise<boolean> {
  const c = await db.consulta.findFirst({
    where: { medicoId, pacienteId, ...CONSULTA_ABRE_HISTORICO },
    select: { id: true },
  });
  return c !== null;
}
