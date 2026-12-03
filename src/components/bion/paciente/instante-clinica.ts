import { instanteFusoClinica } from "@/lib/bion-tipos";

/**
 * M-41: instante de um dia ("YYYY-MM-DD") e hora ("HH:MM") no fuso da clínica.
 *
 * Antes a tela montava `new Date(`${iso}T${hora}:00-03:00`)`, com o
 * deslocamento fixo no texto. A regra do app é usar America/Sao_Paulo: com o
 * fuso fixo, o valor certo de hoje vira erro silencioso se o fuso da clínica
 * mudar, e a conta dos 30 dias do retorno grátis passa a errar sem aviso.
 */
export function instanteDeHorarioClinica(iso: string, hora: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const h = /^(\d{1,2})(?::(\d{2}))?$/.exec(hora.trim());
  if (!d || !h) return null;
  const [, ano, mes, dia] = d.map(Number);
  const horaNum = Number(h[1]);
  const minuto = Number(h[2] ?? 0);
  if (![ano, mes, dia, horaNum, minuto].every(Number.isFinite)) return null;
  if (horaNum > 23 || minuto > 59) return null;
  const ms = instanteFusoClinica(ano!, mes! - 1, dia!, horaNum, minuto);
  return Number.isFinite(ms) ? new Date(ms) : null;
}