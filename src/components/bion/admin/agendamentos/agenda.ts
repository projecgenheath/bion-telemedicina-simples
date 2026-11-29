/**
 * Regras PURAS da tela de Agendamentos do admin (testadas em agenda.teste.ts).
 * Tudo no fuso da clínica (America/Sao_Paulo); o "agora" entra como parâmetro.
 * As mensagens de erro espelham src/app/api/consultas/[id]/route.ts,
 * src/lib/server/financeiro.ts e bloqueio-agenda.ts; o texto do servidor é
 * sempre mostrado quando não há tradução melhor.
 */
import type { ApptStatus, Consulta, TipoAtendimento } from "@/lib/bion-tipos";
import { instanteFusoClinica } from "@/lib/bion-tipos";
import { centavosDoValor } from "../metricas";
import { estadoConsulta, estadoReembolso, type Estado } from "../rotulos";
import { chaveDia, hora as horaDe, limitesDia, mesmoDia, rotuloDia } from "../tempo";

/** Status que liberam o horário (igual a STATUS_LIBERAM_HORARIO do servidor). */
export const STATUS_LIBERAM_HORARIO: ApptStatus[] = ["cancelada", "concluida", "aguardando_reagendamento", "falta_paciente"];
/** Ordem dos filtros de status (todos os status que o servidor aceita). */
export const STATUS_FILTRO: ApptStatus[] = ["confirmada", "pendente_anamnese", "em_espera", "aguardando_reagendamento", "concluida", "cancelada", "falta_paciente"];
/** Sem teleconsulta entre 23:00 e 00:00 (São Paulo) — consultaEmHorarioVedado. */
export const HORA_VEDADA = 23;

export type Periodo = "hoje" | "proximas" | "passadas" | "todas";
export type FiltroPago = "todos" | "pago" | "nao_pago";
export type Filtros = { busca: string; status: ApptStatus | "todos"; medicoId: string; periodo: Periodo; pago: FiltroPago; tipo: TipoAtendimento | "todos" };
export const FILTROS_PADRAO: Filtros = { busca: "", status: "todos", medicoId: "", periodo: "proximas", pago: "todos", tipo: "todos" };

/** Rótulo do tipo de atendimento; "padrao" não ganha chip. */
export const ROTULO_TIPO_ATENDIMENTO: Record<TipoAtendimento, string> = {
  padrao: "Consulta padrão",
  renovacao: "Renovação de receita",
  retorno: "Retorno",
  segunda_opiniao: "Segunda opinião",
};
/** Ordem do filtro "Tipo". */
export const TIPO_FILTRO: TipoAtendimento[] = ["padrao", "renovacao", "retorno", "segunda_opiniao"];

/** Tipo efetivo: ausente (antes da migração) conta como "padrao". */
export const tipoDe = (c: Pick<Consulta, "tipoAtendimento">): TipoAtendimento => c.tipoAtendimento ?? "padrao";

/** Chip do motivo do atendimento (null para "padrao"). */
export function chipTipoAtendimento(c: Pick<Consulta, "tipoAtendimento">): Estado | null {
  const t = tipoDe(c);
  return t === "padrao" ? null : { rotulo: ROTULO_TIPO_ATENDIMENTO[t] ?? "Atendimento", tom: "sinal" };
}

/** Consultas que nasceram desta (renovação/retorno/segunda opinião), da mais antiga para a mais nova. */
export function continuacoesDe(consultas: Consulta[], origemId: string): Consulta[] {
  return consultas.filter((c) => c.consultaOrigemId === origemId && c.id !== origemId).sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
}

/** Link do admin para abrir uma consulta (ex.: a de origem). */
export const linkConsultaAdmin = (id: string) => `/admin-agendamentos?consulta=${encodeURIComponent(id)}`;

export type AbaAgenda = "agenda" | "reembolsos";

const PERIODOS_VALIDOS: Periodo[] = ["hoje", "proximas", "passadas", "todas"];
const PAGOS_VALIDOS: FiltroPago[] = ["todos", "pago", "nao_pago"];

/**
 * Lê os filtros da URL (?busca=&status=&pago=&tipo=&medico=&periodo=).
 * Valor fora da lista volta ao padrão: link antigo ou editado à mão não
 * esconde a agenda nem quebra a tela.
 */
export function filtrosDaUrl(q: { get(nome: string): string | null }): Filtros {
  const status = q.get("status");
  const pago = q.get("pago");
  const tipo = q.get("tipo");
  const periodo = q.get("periodo");
  return {
    busca: q.get("busca") ?? "",
    status: STATUS_FILTRO.includes(status as ApptStatus) ? (status as ApptStatus) : "todos",
    medicoId: q.get("medico") ?? "",
    periodo: PERIODOS_VALIDOS.includes(periodo as Periodo) ? (periodo as Periodo) : FILTROS_PADRAO.periodo,
    pago: PAGOS_VALIDOS.includes(pago as FiltroPago) ? (pago as FiltroPago) : "todos",
    tipo: TIPO_FILTRO.includes(tipo as TipoAtendimento) ? (tipo as TipoAtendimento) : "todos",
  };
}

/**
 * URL da tela de Agendamentos com o estado atual (aba, detalhe e filtros).
 * Só grava o que difere do padrão: filtros iguais geram a mesma URL, então
 * voltar/recarregar não cria entradas repetidas no histórico.
 */
export function urlAgenda(
  f: Filtros,
  extra: { aba?: AbaAgenda; consulta?: string | null; acao?: "desfecho" | null } = {},
): string {
  const q = new URLSearchParams();
  if (extra.aba === "reembolsos") q.set("aba", "reembolsos");
  if (extra.consulta) q.set("consulta", extra.consulta);
  if (extra.acao === "desfecho" && extra.consulta) q.set("acao", "desfecho");
  if (f.busca) q.set("busca", f.busca);
  if (f.status !== "todos") q.set("status", f.status);
  if (f.pago !== "todos") q.set("pago", f.pago);
  if (f.tipo !== "todos") q.set("tipo", f.tipo);
  if (f.medicoId) q.set("medico", f.medicoId);
  if (f.periodo !== FILTROS_PADRAO.periodo) q.set("periodo", f.periodo);
  const s = q.toString();
  return `/admin-agendamentos${s ? `?${s}` : ""}`;
}

/** Minúsculas e sem acento (busca "jose" encontra "José"). */
export function normalizar(t: string | null | undefined): string {
  return String(t ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Filtra e ordena: "hoje"/"próximas" do mais cedo para o mais tarde;
 * "passadas"/"todas" do mais recente para o mais antigo.
 * "Próximas" = do começo de hoje em diante (inclui as de hoje que já passaram).
 */
export function filtrarConsultas(consultas: Consulta[], f: Filtros, agora: number): Consulta[] {
  const { inicio, fim } = limitesDia(agora);
  const termo = normalizar(f.busca);
  const lista = consultas.filter((c) => {
    if (f.status !== "todos" && c.status !== f.status) return false;
    if (f.medicoId && c.medicoId !== f.medicoId) return false;
    if (f.tipo !== "todos" && tipoDe(c) !== f.tipo) return false;
    if (f.pago === "pago" && !c.pago) return false;
    if (f.pago === "nao_pago" && c.pago) return false;
    if (f.periodo === "hoje" && (c.ts < inicio || c.ts >= fim)) return false;
    if (f.periodo === "proximas" && c.ts < inicio) return false;
    if (f.periodo === "passadas" && c.ts >= inicio) return false;
    if (termo && !normalizar(`${c.paciente} ${c.medico} ${c.especialidade}`).includes(termo)) return false;
    return true;
  });
  const asc = f.periodo === "hoje" || f.periodo === "proximas";
  return lista.sort((a, b) => (asc ? a.ts - b.ts : b.ts - a.ts) || a.id.localeCompare(b.id));
}

/** Agrupa por dia (fuso da clínica) mantendo a ordem recebida. */
export function agruparPorDia<T extends { ts: number }>(lista: T[]): { dia: string; ts: number; itens: T[] }[] {
  const grupos: { dia: string; ts: number; itens: T[] }[] = [];
  for (const c of lista) {
    const dia = chaveDia(c.ts);
    const g = grupos[grupos.length - 1];
    if (g && g.dia === dia) g.itens.push(c);
    else grupos.push({ dia, ts: c.ts, itens: [c] });
  }
  return grupos;
}

/** Contagens do topo (sobre as consultas carregadas). */
export function resumoAgenda(consultas: Consulta[], agora: number) {
  const { inicio, fim } = limitesDia(agora);
  let hoje = 0;
  let confirmadas = 0;
  let concluidas = 0;
  let canceladas = 0;
  let aguardando = 0;
  for (const c of consultas) {
    if (c.ts >= inicio && c.ts < fim && c.status !== "cancelada") hoje++;
    if (c.status === "confirmada") confirmadas++;
    else if (c.status === "concluida") concluidas++;
    else if (c.status === "cancelada") canceladas++;
    else if (c.status === "aguardando_reagendamento") aguardando++;
  }
  return { total: consultas.length, hoje, confirmadas, concluidas, canceladas, aguardando };
}

/** O servidor recusa cancelar consulta já cancelada ou concluída (409). */
export const podeCancelar = (c: Pick<Consulta, "status">) => c.status !== "cancelada" && c.status !== "concluida" && c.status !== "falta_paciente";

/** Cancelamento pelo admin: sem multa e reembolso INTEGRAL se a consulta foi paga (regra do servidor). */
export function reembolsoAoCancelar(c: Pick<Consulta, "pago" | "valor">): number {
  return c.pago ? centavosDoValor(c.valor) : 0;
}

export type Horario = { hora: string; livre: boolean; motivo?: "ocupado" | "reservado" | "passado" | "vedado" | "atual" };

/**
 * Grade de horários do médico num dia, marcando o que está livre. Só ajuda a
 * escolher: o servidor confere de novo (conflito do médico e do paciente,
 * reserva vigente, dia bloqueado, 23:00–00:00) dentro da transação travada.
 */
export function horariosDoDia(p: {
  grade: string[];
  dia: string; // AAAA-MM-DD
  medicoId: string;
  consultas: Consulta[];
  /** A consulta em edição (não conta como ocupando o próprio horário). */
  consultaId: string;
  agora: number;
}): Horario[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.dia);
  if (!m) return [];
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const horas = [...new Set(p.grade.filter((h) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h)))].sort();
  const daMesma = p.consultas.filter((c) => c.medicoId === p.medicoId);
  return horas.map((h) => {
    const [hh, mm] = h.split(":").map(Number);
    const t = instanteFusoClinica(ano, mes, dia, hh, mm);
    const atual = daMesma.find((c) => c.id === p.consultaId && c.ts === t);
    if (atual) return { hora: h, livre: false, motivo: "atual" };
    if (hh === HORA_VEDADA) return { hora: h, livre: false, motivo: "vedado" };
    if (t <= p.agora) return { hora: h, livre: false, motivo: "passado" };
    if (daMesma.some((c) => c.id !== p.consultaId && c.ts === t && !STATUS_LIBERAM_HORARIO.includes(c.status))) return { hora: h, livre: false, motivo: "ocupado" };
    const reservado = daMesma.some((c) => {
      const r = c.remarcacaoPendente;
      return c.id !== p.consultaId && r && r.status === "pendente" && Date.parse(r.expiraEm) > p.agora && Date.parse(r.novaData) === t;
    });
    if (reservado) return { hora: h, livre: false, motivo: "reservado" };
    return { hora: h, livre: true };
  });
}

/** Valida um horário digitado à mão ("Outro horário"). */
export function validarHoraManual(h: string): string | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) return "Use o formato HH:MM (ex.: 14:30).";
  if (Number(h.slice(0, 2)) === HORA_VEDADA) return "Não há atendimento entre 23:00 e 00:00.";
  return null;
}

/** Corpo do PATCH { acao: "atualizar" } só com o que mudou (médico SEMPRE por id). */
export function corpoEdicao(
  atual: Pick<Consulta, "ts" | "medicoId" | "especialidade">,
  novo: { dia: string; hora: string; medicoId: string; especialidade: string },
): { acao: "atualizar"; data?: string; hora?: string; medicoId?: string; especialidade?: string } | null {
  const corpo: { acao: "atualizar"; data?: string; hora?: string; medicoId?: string; especialidade?: string } = { acao: "atualizar" };
  if (novo.dia !== chaveDia(atual.ts) || novo.hora !== horaDe(atual.ts)) {
    corpo.data = novo.dia;
    corpo.hora = novo.hora;
  }
  if (novo.medicoId && novo.medicoId !== atual.medicoId) {
    corpo.medicoId = novo.medicoId;
    if (novo.especialidade && novo.especialidade !== atual.especialidade) corpo.especialidade = novo.especialidade;
  }
  return Object.keys(corpo).length > 1 ? corpo : null;
}

/** Corpo que desfaz uma edição (volta data, hora e médico de antes). */
export function corpoDesfazer(antes: Pick<Consulta, "ts" | "medicoId" | "especialidade">) {
  return {
    acao: "atualizar" as const,
    data: chaveDia(antes.ts),
    hora: horaDe(antes.ts),
    ...(antes.medicoId ? { medicoId: antes.medicoId } : {}),
    especialidade: antes.especialidade,
  };
}

/** Negar reembolso exige resposta ao paciente com 10+ caracteres (regra do servidor). */
export function validarRespostaNegar(resposta: string): string | null {
  return resposta.trim().length < 10 ? "Explique o motivo ao paciente (mínimo de 10 caracteres)." : null;
}

/** Mensagem clara para os erros das rotas de consulta e reembolso. */
export function explicarErro(status: number, erro: string | null | undefined): string {
  const msg = String(erro ?? "").trim();
  if (status === 0) return "Sem conexão com o servidor. Nada foi alterado; tente de novo.";
  if (status === 401 || status === 403) return "Sem permissão. Entre de novo com uma conta de administrador.";
  if (status === 404) return msg || "Não encontrado. Atualize a tela.";
  if (status === 409 && /alterada por outra pessoa/i.test(msg)) return "Outra pessoa mudou esta consulta agora há pouco. Atualize a tela e tente de novo.";
  if (msg) return msg;
  return `O servidor respondeu ${status}. Nada foi alterado.`;
}

const MOTIVO_REAGENDAMENTO: Record<string, string> = {
  medico_cancelou: "Médico cancelou o dia",
  falha_tecnica: "Falha técnica",
  falta_medico: "Médico não compareceu",
};

/** Chips do card/linha: sempre texto + cor. */
export function chipsConsulta(c: Consulta, agora: number): Estado[] {
  const out: Estado[] = [estadoConsulta(c.status)];
  const tipo = chipTipoAtendimento(c);
  if (tipo) out.push(tipo);
  if (c.status !== "cancelada") out.push(c.pago ? { rotulo: "Pago", tom: "ok" } : { rotulo: "Não pago", tom: "atencao" });
  if (c.motivoReagendamento) out.push({ rotulo: MOTIVO_REAGENDAMENTO[c.motivoReagendamento] ?? "Reagendar", tom: "atencao" });
  if (c.remarcada) out.push({ rotulo: "Remarcada", tom: "neutro" });
  const r = c.remarcacaoPendente;
  if (r && r.status === "pendente" && Date.parse(r.expiraEm) > agora)
    out.push({
      rotulo: `Multa pendente até ${mesmoDia(Date.parse(r.expiraEm), agora) ? horaDe(Date.parse(r.expiraEm)) : `${rotuloDia(Date.parse(r.expiraEm), agora)} às ${horaDe(Date.parse(r.expiraEm))}`}`,
      tom: "dinheiro",
    });
  if (c.falta) out.push({ rotulo: "Falta do paciente", tom: "atencao" });
  if (c.reembolsoManual) {
    const e = estadoReembolso(c.reembolsoManual.status);
    out.push({ rotulo: `Reembolso ${e.rotulo.toLowerCase()}`, tom: e.tom });
  }
  return out;
}
