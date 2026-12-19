/**
 * CNPJ (isomórfico): limpeza, máscara progressiva, formatação e validação
 * oficial dos dois dígitos verificadores (módulo 11).
 *
 * O valor persistido no banco (Clinica.cnpj) é sempre a string de 14 dígitos
 * numéricos normalizados (sem pontuação).
 */

/** Extrai apenas os dígitos do CNPJ (no máximo 14). */
export function digitosCnpj(v: string): string {
  return v.replace(/\D/g, "").slice(0, 14);
}

/** Máscara progressiva "00.000.000/0000-00" durante a digitação. */
export function mascararCnpjDigitacao(v: string): string {
  const d = digitosCnpj(v);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** Formata 14 dígitos para exibição ("00.000.000/0000-00"). */
export function formatarCnpj(v: string | null | undefined): string {
  if (!v) return "";
  const d = digitosCnpj(v);
  return d.length === 14 ? mascararCnpjDigitacao(d) : v;
}

function calcularDigito(base: string, pesos: readonly number[]): number {
  let soma = 0;
  for (let i = 0; i < pesos.length; i++) {
    soma += Number(base[i]) * pesos[i];
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

const PESOS_DV1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const PESOS_DV2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

export type ResultadoCnpj =
  | { ok: true; digitos: string; formatado: string }
  | { ok: false; erro: string };

/** Valida CNPJ brasileiro (14 dígitos, não repetidos, dígitos verificadores válidos). */
export function validarCnpj(entrada: string | null | undefined): ResultadoCnpj {
  if (typeof entrada !== "string" || !entrada.trim()) {
    return { ok: false, erro: "Informe o CNPJ da clínica." };
  }
  const d = entrada.replace(/\D/g, "");
  if (d.length !== 14) {
    return { ok: false, erro: "O CNPJ deve ter 14 dígitos." };
  }
  if (/^(\d)\1{13}$/.test(d)) {
    return { ok: false, erro: "CNPJ inválido." };
  }
  const dv1 = calcularDigito(d.slice(0, 12), PESOS_DV1);
  if (dv1 !== Number(d[12])) {
    return { ok: false, erro: "CNPJ inválido (dígito verificador não confere)." };
  }
  const dv2 = calcularDigito(d.slice(0, 13), PESOS_DV2);
  if (dv2 !== Number(d[13])) {
    return { ok: false, erro: "CNPJ inválido (dígito verificador não confere)." };
  }
  return { ok: true, digitos: d, formatado: mascararCnpjDigitacao(d) };
}
