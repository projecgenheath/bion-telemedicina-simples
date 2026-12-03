/**
 * Decisão do polling da remarcação com multa (isolada para teste).
 *
 * Três leituras possíveis do GET /api/consultas/[id]/remarcacao:
 *   - objeto com status       → atualiza a tela; status terminal para o polling
 *   - `null`                  → o servidor não tem NENHUMA reserva para esta
 *                               consulta: a reserva sumiu (liberada, prazo
 *                               encerrado em outra sessão…). Estado terminal
 *                               que a tela precisa mostrar — antes o polling
 *                               seguia para sempre em "Aguardando o pagamento".
 *   - `undefined`             → falha transitória (rede/HTTP): tenta de novo.
 */
export type AcaoPollingRemarcacao = "seguir" | "parar" | "reserva_liberada";

export function acaoDoPollingRemarcacao(
  r: { status: string } | null | undefined,
  terminais: readonly string[],
): AcaoPollingRemarcacao {
  if (r === undefined) return "seguir";
  if (r === null) return "reserva_liberada";
  return terminais.includes(r.status) ? "parar" : "seguir";
}