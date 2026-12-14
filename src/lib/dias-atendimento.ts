/**
 * Dias de atendimento do médico (PerfilMedico.diasAtendimento, JSON em TEXT).
 *
 * Formato oficial: array de números 0 (Dom) … 6 (Sáb). Vazio = todos os dias.
 * Em produção há dado antigo gravado como TEXTO: ["1","2","3","4","5"]
 * (conta demo do médico, 08/12/2026). Lido como está, "1" !== 1:
 *  - a tela "Sua semana" mostrava todos os dias como "Não atende";
 *  - o servidor (conferirDiasEPausas) recusava agendamento em qualquer dia;
 *  - ao salvar a agenda, o app reenviava as strings e o PATCH respondia 400
 *    "diasAtendimento deve ser um array de números de 0 (Dom) a 6 (Sáb).".
 *
 * Regra: aceita número ou texto de um dígito "0".."6"; tira repetidos e
 * ordena. Nunca transforma uma lista com conteúdo em vazia (= todos os dias)
 * sem querer: só descarta item que não é dia nenhum.
 */

function diaDe(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 && v <= 6 ? v : null;
  if (typeof v === "string" && /^[0-6]$/.test(v.trim())) return Number(v.trim());
  return null;
}

/** Lista de dias válida (números 0–6, sem repetição, ordenada). Aceita JSON em texto. */
export function normalizarDiasAtendimento(bruto: unknown): number[] {
  let v: unknown = bruto;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v || "[]");
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const dias = new Set<number>();
  for (const item of v) {
    const d = diaDe(item);
    if (d !== null) dias.add(d);
  }
  return [...dias].sort((a, b) => a - b);
}

/**
 * Para o PATCH: `ok: false` quando o valor não é uma lista, ou quando a
 * lista tem itens mas NENHUM é um dia válido (não gravar [] = todos os dias
 * no lugar do que o médico tinha). Lista vazia de verdade continua válida.
 */
export function lerDiasAtendimentoDoCorpo(bruto: unknown): { ok: true; dias: number[] } | { ok: false } {
  if (!Array.isArray(bruto)) return { ok: false };
  const dias = normalizarDiasAtendimento(bruto);
  if (bruto.length > 0 && dias.length === 0) return { ok: false };
  return { ok: true, dias };
}

export type PausaSemanal = { dia: number; inicio: string; fim: string };

/** Pausas semanais: aceita `dia` como número ou texto "0".."6". JSON em texto também. */
export function normalizarPausasSemanais(bruto: unknown): PausaSemanal[] {
  let v: unknown = bruto;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v || "[]");
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const saida: PausaSemanal[] = [];
  for (const p of v) {
    if (!p || typeof p !== "object") continue;
    const o = p as { dia?: unknown; inicio?: unknown; fim?: unknown };
    const dia = diaDe(o.dia);
    if (dia === null) continue;
    if (typeof o.inicio !== "string" || typeof o.fim !== "string") continue;
    saida.push({ dia, inicio: o.inicio, fim: o.fim });
  }
  return saida;
}
