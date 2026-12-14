import { gradeTotalmenteVazia, normalizarGrade } from "@/lib/grade-semana";

/** Valor que o banco grava quando o médico ainda não escolheu o preço. */
export const VALOR_INICIAL_CONSULTA = 150;

export const MS_24H = 24 * 60 * 60 * 1000;
export const MS_7D = 7 * 24 * 60 * 60 * 1000;
/** O aviso sai quando faltam entre 25 e 35 minutos: o job roda a cada minuto. */
export const AVISO_30_MIN_MIN = 25 * 60 * 1000;
export const AVISO_30_MAX = 35 * 60 * 1000;

export function faltasDoMedico(valor: number, horarios: string): { preco: boolean; agenda: boolean } {
  return {
    preco: valor === VALOR_INICIAL_CONSULTA,
    agenda: gradeTotalmenteVazia(normalizarGrade(horarios)),
  };
}

export function medicoAindaSemConfigurar(valor: number, horarios: string): boolean {
  const f = faltasDoMedico(valor, horarios);
  return f.preco || f.agenda;
}

/** Uma vez, entre 24 h e 7 dias depois da aprovação. */
export function naJanelaDoLembrete(aprovadoEm: Date, agora: Date): boolean {
  const idade = agora.getTime() - aprovadoEm.getTime();
  return idade >= MS_24H && idade <= MS_7D;
}

export function naJanelaDos30Min(inicio: Date, agora: Date): boolean {
  const falta = inicio.getTime() - agora.getTime();
  return falta >= AVISO_30_MIN_MIN && falta <= AVISO_30_MAX;
}

export function quandoEmSaoPaulo(data: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(data);
}
