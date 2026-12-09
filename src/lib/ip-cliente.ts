/**
 * IP do cliente atrás da Vercel, a partir dos cabeçalhos.
 * A Vercel sobrescreve x-real-ip. O primeiro salto de x-forwarded-for
 * quem chama pode forjar; a Vercel acrescenta o IP real no fim da lista.
 */
export function ipDosCabecalhos(ler: (nome: string) => string | null | undefined): string {
  const real = ler("x-real-ip")?.trim();
  if (real) return real;
  const fwd = ler("x-forwarded-for");
  if (fwd) {
    const partes = fwd.split(",").map((p) => p.trim()).filter(Boolean);
    const ultimo = partes[partes.length - 1];
    if (ultimo) return ultimo;
  }
  return "desconhecido";
}
