/* ==================================================================== */
/* BION — etiqueta ÚNICA de estado da consulta (visão do paciente)       */
/*                                                                       */
/* Módulo puro: recebe a consulta + o que a tela já calcula (janela da   */
/* sala, janela e status da triagem) e devolve a etiqueta mais relevante */
/* no momento. Ordem de prioridade (a primeira que valer ganha):         */
/*   1. Aguardando pagamento — status "em_espera" ou pago === false      */
/*      (o pagamento é o que confirma a consulta; api/consultas).        */
/*   2. Sala aberta          — 30 min antes até 2 h depois do horário.   */
/*   3. Remarcação pendente  — nova data reservada aguardando a multa.   */
/*   4. Triagem em andamento — anamnese começada e não concluída.        */
/*   5. Falta a triagem      — anamnese não iniciada e ainda dá tempo    */
/*      (ou status legado "pendente_anamnese").                          */
/*   6. Confirmada           — nada pendente.                            */
/* ==================================================================== */

export type StatusTriagem = "feita" | "andamento" | "nao_iniciada";

export type TomEtiqueta = "pagamento" | "sala" | "remarcacao" | "triagem" | "ok" | "neutro";

export type EtiquetaConsulta = { texto: string; tom: TomEtiqueta };

export type EntradaEtiqueta = {
  status: string;
  pago?: boolean;
  /** Piloto sem cobrança: pago=false de propósito; não é "aguardando pagamento". */
  semCobranca?: boolean;
  remarcacaoPendente?: { status: string; expiraEm: string } | null;
  salaAberta: boolean;
  triagem: StatusTriagem;
  triagemDisponivel: boolean;
  agora?: number;
};

export function etiquetaConsulta(e: EntradaEtiqueta): EtiquetaConsulta {
  const agora = e.agora ?? Date.now();
  if (e.status === "em_espera" || (e.pago === false && !e.semCobranca))
    return { texto: "Aguardando pagamento", tom: "pagamento" };
  if (e.salaAberta) return { texto: "Sala aberta", tom: "sala" };
  const r = e.remarcacaoPendente;
  if (r && r.status === "pendente" && new Date(r.expiraEm).getTime() > agora) {
    return { texto: "Remarcação pendente", tom: "remarcacao" };
  }
  if (e.triagem === "andamento" && e.triagemDisponivel) return { texto: "Triagem em andamento", tom: "triagem" };
  if (e.triagem !== "feita" && (e.triagemDisponivel || e.status === "pendente_anamnese")) {
    return { texto: "Falta a triagem", tom: "triagem" };
  }
  return { texto: "Confirmada", tom: "ok" };
}

/** Classes da etiqueta por tom (pares conferidos em scripts/teste_contraste_paciente.ts). */
export const CLASSE_ETIQUETA: Record<TomEtiqueta, string> = {
  pagamento: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  sala: "bg-emerald-700 text-white",
  remarcacao: "bg-bion-sea/12 text-bion-sea dark:bg-[#C4B5FD]/15 dark:text-[#DDD6FE]",
  triagem: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  ok: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-200",
  neutro: "bg-bion-ink/8 text-bion-ink dark:bg-white/10 dark:text-bion-paper",
};

/**
 * Rótulo de status para LISTAS (histórico do Perfil, "Ver tudo").
 * Antes, qualquer status fora de concluída/cancelada aparecia como
 * "Confirmada" — inclusive consulta sem pagamento ou sem triagem.
 * M13: mapa explícito para TODOS os ApptStatus — `falta_paciente` caía no
 * default "Agendada" e a consulta encerrada por falta parecia futura.
 */
export function rotuloHistorico(status: string, pago?: boolean): EtiquetaConsulta {
  switch (status) {
    case "concluida":
      return { texto: "Realizada", tom: "ok" };
    case "cancelada":
      return { texto: "Cancelada", tom: "neutro" };
    case "falta_paciente":
      return { texto: "Falta registrada", tom: "neutro" };
    case "em_espera":
      return { texto: "Aguardando pagamento", tom: "pagamento" };
    case "pendente_anamnese":
      return pago === false ? { texto: "Aguardando pagamento", tom: "pagamento" } : { texto: "Falta a triagem", tom: "triagem" };
    case "aguardando_reagendamento":
      return { texto: "Aguardando reagendamento", tom: "pagamento" };
    case "confirmada":
      return pago === false ? { texto: "Aguardando pagamento", tom: "pagamento" } : { texto: "Confirmada", tom: "ok" };
    default:
      return { texto: "Agendada", tom: "neutro" };
  }
}
