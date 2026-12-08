/**
 * Regras e textos da tela de Repasses (funções PURAS, testadas em
 * formatos.teste.ts). As mensagens dos erros 409 espelham as constantes de
 * src/lib/server/repasse.ts (ERRO_*) e http.ts (ERRO_JA_REPASSADO); o texto
 * do servidor é sempre mostrado junto, então nada se perde se ele mudar.
 */
import type { ResultadoFechamento } from "./tipos";

// B-30: igual a repasse.ts (HORA_FECHAMENTO_MIN) — hoje só fecha a partir
// das 23:30 (SP), depois do prazo final do desfecho (23:30).
export const HORA_FECHAMENTO_MIN = 23 * 60 + 30; // 23:30

/** CPF (11) → 000.000.000-00; CNPJ (14, inclusive alfanumérico) → 00.000.000/0000-00. Outro formato: como veio. */
export function formatarDocumento(doc: string | null | undefined): string {
  const d = String(doc ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  if (/^\d{11}$/.test(d)) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (/^[0-9A-Z]{12}\d{2}$/.test(d)) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  return String(doc ?? "") || "—";
}

export const rotuloItem = (tipo: string) =>
  tipo === "consulta" ? "Consulta" : tipo === "multa_cancelamento" ? "Multa de cancelamento" : tipo === "multa_remarcacao" ? "Multa de remarcação" : tipo === "renovacao" ? "Renovação de receita" : tipo;
export const rotuloAjuste = (motivo: string, renovacao = false) =>
  motivo === "reembolso" && renovacao ? "Reembolso de renovação de receita" : motivo === "reembolso" ? "Reembolso ao paciente" : motivo === "saldo_anterior" ? "Saldo de desconto anterior" : motivo;

/* ---------------- Fechar agora ---------------- */

/** Mesma regra do servidor (validarCompetenciaParaFechar): dia real, não futuro; hoje só a partir das 23:30 (SP). */
export function validarCompetencia(dia: string, hojeSP: string, minutosSP: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(Date.parse(`${dia}T12:00:00Z`))) return "Use uma data real.";
  if (dia > hojeSP) return "Não dá para fechar um dia que ainda não chegou.";
  if (dia === hojeSP && minutosSP < HORA_FECHAMENTO_MIN)
    return "O dia de hoje só pode ser fechado a partir das 23:30 (depois do prazo de desfecho).";
  return null;
}

export function resumoFechamento(resultados: ResultadoFechamento[]) {
  const conta = { fechado: 0, ja_fechado: 0, sem_itens: 0, erro: 0 };
  let liquido = 0;
  for (const r of resultados) {
    conta[r.situacao]++;
    if (r.situacao === "fechado") liquido += r.liquidoCentavos ?? 0;
  }
  return { ...conta, liquidoCentavos: liquido };
}

/** Agrupa por competência mantendo a ordem do servidor (a pagar: mais antiga primeiro). */
export function agruparPorCompetencia<T extends { competencia: string }>(lista: T[]): { competencia: string; itens: T[] }[] {
  const grupos: { competencia: string; itens: T[] }[] = [];
  for (const r of lista) {
    const g = grupos.find((x) => x.competencia === r.competencia);
    if (g) g.itens.push(r);
    else grupos.push({ competencia: r.competencia, itens: [r] });
  }
  return grupos;
}
