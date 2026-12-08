/**
 * Vínculo médico ↔ paciente (decisão do Alisson, 03/12/2026): o médico lê o
 * histórico do paciente SÓ a partir do momento em que o paciente paga.
 * Consulta não paga (em_espera aguardando o checkout) ou cancelada NÃO abre
 * o histórico. Retorno grátis nasce com pago=true e abre (valor 0, mas é
 * continuidade de uma consulta paga).
 *
 * Fonte única da regra: a cláusula Prisma abaixo é usada na lista de
 * pacientes do médico (dados.ts), na visibilidade de arquivos
 * (arquivos-acesso.ts), no prontuário (evolução) e na caixa de resultados.
 * Arquivo sem "server-only" para o teste unitário rodar com bun puro.
 */

/** Cláusula Prisma (ConsultaWhereInput) da consulta que abre o histórico. */
export const CONSULTA_ABRE_HISTORICO = {
  pago: true,
  status: { not: "cancelada" },
} as const;

/** Mesma regra em memória (para dados já carregados e para o teste). */
export function consultaAbreHistorico(c: { pago: boolean; status: string }): boolean {
  return c.pago === true && c.status !== "cancelada";
}
