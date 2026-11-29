/**
 * Leitura de números que chegam de fontes mistas na ficha do paciente.
 *
 * G-02 da auditoria: peso e altura são `String?` no banco (`schema.prisma`)
 * e a rota da evolução devolve como vieram. O parser antigo da ficha só
 * aceitava `number`, então o fallback "do cadastro" nunca preenchia nada e a
 * tela mostrava "—" mesmo com o dado salvo. Aceita número e string numérica,
 * inclusive com vírgula decimal ("72,5").
 */
export function numeroOuNull(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}