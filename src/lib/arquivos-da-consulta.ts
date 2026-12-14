/**
 * Arquivos que o médico pode ver nesta sala.
 * O campo `consulta` é um rótulo, não o id. O vínculo confiável é o paciente.
 * Um arquivo antigo sem pacienteId entra se o rótulo for exatamente o id.
 */
export function arquivosDestaConsulta<T extends { pacienteId?: string | null; consulta: string }>(
  arquivos: readonly T[],
  pacienteId: string | undefined,
  consultaId: string | undefined,
): T[] {
  const paciente = pacienteId?.trim() ?? "";
  const consulta = consultaId?.trim() ?? "";
  if (!paciente && !consulta) return [];
  return arquivos.filter(
    (a) => (paciente !== "" && a.pacienteId === paciente) || (consulta !== "" && a.consulta === consulta),
  );
}
