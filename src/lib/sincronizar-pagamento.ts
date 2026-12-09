import type { ApptStatus } from "@/lib/bion-tipos";

const STATUS_CONSULTA: readonly ApptStatus[] = [
  "confirmada",
  "pendente_anamnese",
  "cancelada",
  "concluida",
  "em_espera",
  "aguardando_reagendamento",
  "falta_paciente",
];

/** Status que o servidor devolveu e a tela do paciente conhece. */
export function statusDeConsultaPaga(status: string): ApptStatus | null {
  return (STATUS_CONSULTA as readonly string[]).includes(status) ? (status as ApptStatus) : null;
}

/**
 * Consultas cuja tela ainda diz "Aguardando pagamento".
 * Cancelada e falta não entram: o rótulo delas não é o de cobrar de novo.
 */
export function consultasAguardandoPagamento(
  lista: { id: string; status: string; pago?: boolean }[],
): string[] {
  return lista
    .filter((c) => c.pago === false && c.status !== "cancelada" && c.status !== "falta_paciente")
    .map((c) => c.id);
}
