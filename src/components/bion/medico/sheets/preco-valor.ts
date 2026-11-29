/**
 * Leitura do preço digitado no PrecoSheet, sem React (testável isolado).
 *
 * B-10: sem ambiguidade. Com VÍRGULA, o ponto é separador de milhar
 * ("1.234,56" → 1234.56). Sem vírgula e com grupos de 3 dígitos, o ponto
 * também é milhar ("1.500" → 1500, nunca R$ 1,50); nos demais casos é
 * decimal ("1234.56" → 1234.56; "12.50" → 12.5, não 1250).
 * A string inteira tem de ser um número: "2,5,0" era aceito como 2,5.
 * Mesma regra do `parseValorBRL` (../metricas), usado no resto do app.
 */
export function lerValorReais(texto: string): number {
  const t = texto.trim().replace(/\s/g, "").replace(/^R\$/i, "");
  if (!t) return Number.NaN;
  const temVirgula = t.includes(",");
  let limpo: string;
  if (temVirgula) {
    limpo = t.replace(/\./g, "").replace(",", "."); // 1.234,56 → 1234.56
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    limpo = t.replace(/\./g, ""); // 1.500 → 1500
  } else {
    limpo = t; // 1234.56 → 1234.56
  }
  if (!/^\d+(\.\d+)?$/.test(limpo)) return Number.NaN;
  return Number.parseFloat(limpo);
}