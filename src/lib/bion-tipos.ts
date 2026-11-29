/* ==================================================================== */
/* BION — tipos públicos e formatação (módulo puro, sem estado)          */
/*                                                                       */
/* Extraído de bion-store.tsx (item 8 da auditoria de hardening —        */
/* divisão do monólito). O store continua re-exportando tudo, então      */
/* os imports existentes (`@/lib/bion-store`) seguem funcionando.        */
/* ==================================================================== */

export type ApptStatus =
  | "confirmada"
  | "pendente_anamnese"
  | "cancelada"
  | "concluida"
  | "em_espera"
  // médico cancelou o dia ou houve falha técnica: o paciente escolhe remarcar ou reembolso integral
  | "aguardando_reagendamento"
  // desfecho terminal: paciente não entrou na sala (médico recebe; reembolso manual em 7 dias)
  | "falta_paciente";

/** Anamnese guiada pela BION IA (resumo sincronizado com o servidor). */
export type AnamneseResumo = {
  id: string;
  consultaId: string;
  medico: string;
  especialidade: string;
  etapa: string;
  status: "em_andamento" | "concluida";
  coleta: Record<string, Record<string, unknown>>;
  documentos: { nome: string; tipo: string; exameImportado: boolean; resumo?: string }[];
  atualizadaEm: string;
  ts: number;
};

export type Consulta = {
  id: string;
  medico: string;
  especialidade: string;
  paciente: string;
  medicoId?: string; // ids do servidor — usados pela mensageria e contactos
  pacienteId?: string;
  data: string; // "Hoje" | "14 Dez"
  hora: string; // "14:30"
  status: ApptStatus;
  ts: number; // timestamp para filtros de período e contagem regressiva
  remarcada?: boolean;
  motivoCancelamento?: string;
  motivoConsulta?: string;
  valor?: string;
  pago?: boolean;
  resumoMedico?: string;
  dataISO?: string;
  // Remarcação com multa aguardando pagamento: dataISO continua valendo;
  // novaData fica reservada até expiraEm (ISO). null/ausente = nenhuma.
  remarcacaoPendente?: { novaData: string; expiraEm: string; multaCentavos: number; status: "pendente" } | null;
  // Falta do paciente (evento falta_paciente): sem reembolso automático.
  falta?: boolean;
  // Pedido manual de reembolso (status: em_analise | aprovado | negado | processado | falhou).
  reembolsoManual?: { status: string; respostaAdmin: string | null } | null;
  // Fim do prazo (ISO) para pedir reembolso de uma falta; null sem falta.
  podePedirAte?: string | null;
  // Só em aguardando_reagendamento: médico cancelou, falha técnica ou o médico não compareceu.
  motivoReagendamento?: "medico_cancelou" | "falha_tecnica" | "falta_medico" | null;
  /** Data de retorno sugerida pelo médico nesta consulta (ISO), se houver. */
  retornoSugeridoEm?: string | null;
  // Tipo de atendimento (CHECK no banco). Ausente = "padrao" (antes da migração).
  tipoAtendimento?: TipoAtendimento;
  // Renovação/retorno/segunda opinião: a consulta de origem (null se apagada).
  consultaOrigemId?: string | null;
};

export type TipoAtendimento = "padrao" | "renovacao" | "retorno" | "segunda_opiniao";
export const TIPOS_ATENDIMENTO: TipoAtendimento[] = ["padrao", "renovacao", "retorno", "segunda_opiniao"];
/** Valor desconhecido ou ausente vira "padrao" (tolera o banco antes da migração). */
export function normalizarTipoAtendimento(v: unknown): TipoAtendimento {
  return typeof v === "string" && (TIPOS_ATENDIMENTO as string[]).includes(v) ? (v as TipoAtendimento) : "padrao";
}

export type Arquivo = {
  id: string;
  nome: string;
  tipo: string;
  tamanhoKb: number;
  enviadoPor: "paciente" | "medico";
  data: string;
  consulta: string;
  url?: string;
  storagePath?: string | null;
  /** A3: paciente destinatário (null = legado sem destinatário identificado). */
  pacienteId?: string | null;
};

export type Documento = {
  id: string;
  /** "exame" é o tipo legado aceito pelo servidor (B-15); novo documento usa "exame_solicitado". */
  tipo: "receita" | "atestado" | "exame" | "exame_solicitado";
  titulo: string;
  medico: string;
  /** Identificador do médico emissor (para cancelar/renovar só o próprio). */
  medicoId?: string;
  paciente: string;
  /** Identificador do paciente (M-9: filtros usam ID, nunca o nome). */
  pacienteId?: string;
  /** Consulta em que o documento foi emitido (A7: vínculo real vindo do
   *  servidor; null/ausente = sem consulta vinculada, ex.: receita renovada). */
  consultaId?: string | null;
  conteudo: string;
  data: string;
  /** Criação em ISO 8601 (createdAt do servidor): data confiável para o
   *  fallback de documentos sem consultaId. `data` é só texto de exibição. */
  criadoEm?: string;
  medicamento?: string;
  posologia?: string;
  duracao?: string;
  observacoes?: string;
  cid?: string;
  /** Receita de controlado marcada pelo médico (docs antigos: false). */
  controlado?: boolean;
  /** 20261103a: cancelado pelo médico emissor (continua no histórico). */
  status?: "emitido" | "cancelado";
  canceladoEm?: string | null;
  /** Identificação formal p/ a via impressa (melhoria nº 6): CRM do médico
   *  emissor e CPF/nascimento do paciente, vindos dos cadastros via
   *  documentoWire. Ausentes quando o cadastro não os tem. */
  medicoCrm?: string;
  pacienteCpf?: string;
  /** "YYYY-MM-DD" (dia de calendário) ou ausente. */
  pacienteNascimento?: string;
  /** Código de verificação pública da via (item 26): id + HMAC calculado
   *  no servidor (documentoWire) e impresso nos PDFs; a conferência em
   *  /verificar/[codigo] não expõe dado clínico. Ausente em objetos
   *  montados localmente sem passar pelo wire. */
  codigoVerificacao?: string;
};

export type NotifTipo = "lembrete" | "mensagem" | "receita" | "agenda" | "exame" | "suporte";

export type Mensagem = {
  id: string;
  deId: string;
  de: string;
  paraId: string;
  para: string;
  texto: string;
  lida: boolean;
  minha: boolean;
  quando: string; // "Hoje às 09:12" | "dd/mm/aaaa às hh:mm"
  ts: number;
};

export type Notificacao = {
  id: string;
  /** perfil destinatário; ausente = todos */
  para?: Sessao["role"];
  tipo: NotifTipo;
  titulo: string;
  texto: string;
  hora: string;
  lida: boolean;
};

export type Medico = {
  id: string;
  nome: string;
  crm: string;
  especialidade: string;
  subespecialidades: string[];
  valor: number;
  avaliacao: number;
  numAvaliacoes: number;
  formacao: string;
  experiencia: string;
  idiomas: string[];
  bio: string;
  foto?: string;
  // "arquivado" vem do DELETE lógico do admin (usuário inativo + perfil
  // arquivado, histórico preservado); não é status de criação/edição.
  status: "ativo" | "pendente" | "suspenso" | "arquivado";
  /** Grade PADRÃO de horários (vale para todos os dias sem lista própria). */
  horariosDisponiveis: string[];
  /** Listas próprias por dia da semana ("0"=Dom … "6"=Sáb) que substituem
   *  o padrão naquele dia — regra única em lib/grade-semana.ts. */
  horariosPorDia: Record<string, string[]>;
  /** Dias da semana atendidos (0=Dom … 6=Sáb). Vazio = todos os dias. */
  diasAtendimento: number[];
  /** Pausas semanais fixas (ex.: almoço de terças 12:00–13:00). */
  pausasSemanais: { dia: number; inicio: string; fim: string }[];
};

export type TicketSuporte = {
  id: string;
  usuario: string;
  /** "admin": chamado aberto por um administrador (auditoria admin 09/11). */
  perfil: "paciente" | "medico" | "admin";
  assunto: string;
  categoria: "tecnico" | "pagamento" | "agendamento" | "outro";
  mensagem: string;
  data: string;
  status: "aberto" | "em_andamento" | "resolvido";
  resposta?: string;
  respondidoPor?: string;
  dataResposta?: string;
};

export type Lembrete = {
  id: string;
  titulo: string;
  horario: string;
  tipo: "Medicação" | "Consulta" | "Exame" | "Hidratação";
  frequencia: string;
  feito: boolean;
  /** F7: quando o feito foi marcado (ISO). Só existe após a migração
   *  20261104a; o feito exibido é resolvido por dia em lembrete-ciclo. */
  feitoEm?: string | null;
  medicamento?: string;
};

export type PacientePerfil = {
  nome: string;
  idade: number;
  genero: string;
  cpf: string;
  email: string;
  telefone: string;
  convenio: string;
  alergias: string[];
  medicamentos: string[];
  tipoSanguineo: string;
  peso?: string;
  altura?: string;
  profissao?: string;
  estadoCivil?: string;
  comorbidades?: string[];
  foto?: string;
};

// Medição do paciente (peso | altura | pa) — app imersivo, seção 2
export type Medicao = {
  id: string;
  tipo: "peso" | "altura" | "pa";
  valor1: number;
  valor2?: number;
  criadoEm: string; // ISO
  quando: string; // rótulo curto ("12 Jan", "Hoje")
};

// Resultado de exame laboratorial lido pela BION IA ou cadastrado manualmente
export type ItemExame = {
  nome: string;
  valor: number;
  unidade?: string;
  refMin?: number;
  refMax?: number;
};

export type ExameLab = {
  id: string;
  titulo: string;
  dataColeta: string; // ISO
  itens: ItemExame[];
  arquivoNome?: string;
  origem: "bion-ia" | "manual";
  quando: string; // rótulo curto
};

export type Sessao = {
  id?: string;
  role: "paciente" | "medico" | "admin";
  nome: string;
  email?: string;
};

export type Avaliacao = {
  id: string;
  paciente: string;
  /** Identificador do paciente (B-6: filtros usam ID, nunca o nome). */
  pacienteId?: string;
  medico: string;
  /** Identificador do médico (B-6: filtros usam ID, nunca o nome). */
  medicoId?: string;
  especialidade: string;
  nota: number; // 1-5
  comentario?: string;
  pontualidade?: number;
  atencao?: number;
  clareza?: number;
  quando: string;
  ts: number;
};

export type Consentimento = {
  id: string;
  paciente: string;
  quem: string;
  perfil: Sessao["role"];
  finalidade: string;
  documentos: number;
  quando: string;
  aceito: boolean;
};

export type AuditCategoria =
  | "autenticacao"
  | "consulta"
  | "documento"
  | "prontuario"
  | "usuario"
  | "admin"
  | "suporte"
  | "consentimento"
  | "sistema";

export type AuditSeveridade = "info" | "warning" | "critical";

export type AuditLog = {
  id: string;
  ts: number;
  acao: string;
  categoria: AuditCategoria;
  severidade: AuditSeveridade;
  usuario: string;
  role: Sessao["role"];
  entidade?: string;
  entidadeId?: string;
  detalhes?: string;
};

export type PacienteRegistro = {
  id: string;
  nome: string;
  email: string;
  telefone: string;
  cpf: string;
  idade: number;
  /** "YYYY-MM-DD" (dia de calendário, sem fuso) ou null se não preenchida. */
  dataNascimento?: string | null;
  /** Admin (LGPD): só o ano de nascimento; a data completa sai por "Revelar". */
  anoNascimento?: number | null;
  /** Admin (LGPD): CPF, telefone e nascimento chegaram mascarados do servidor. */
  piiMascarado?: boolean;
  genero: string;
  convenio: string;
  status: "ativo" | "inativo";
  desde: string;
};

/* ==================================================================== */
/* Formatação (client-side, a partir dos timestamps enviados pela API)  */
/* ==================================================================== */

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/**
 * A6 — fuso único de exibição: todas as datas/horas da interface são
 * formatadas em America/Sao_Paulo, independentemente do fuso do navegador
 * (médico viajando, VPN, máquina em UTC etc.).
 */
export const FUSO_CLINICA = "America/Sao_Paulo";

/**
 * M-35: dia da semana (0 = domingo) no fuso da clínica. O lembrete de
 * medicamento usava `new Date().getDay()`, que segue o fuso do aparelho —
 * um paciente viajando criava o lembrete no dia errado.
 */
export function diaSemanaClinica(d: Date | string | number = Date.now()): number {
  const nome = new Intl.DateTimeFormat("en-US", { timeZone: FUSO_CLINICA, weekday: "short" }).format(new Date(d));
  const i = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(nome);
  return i < 0 ? new Date(d).getDay() : i;
}

type PartesData = { ano: number; mes: number; dia: number; hora: number; minuto: number };

const fmtPartes = new Intl.DateTimeFormat("en-US", {
  timeZone: FUSO_CLINICA,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});

/** Ano/mês(0-11)/dia/hora/minuto do instante no fuso da clínica. */
export function partesFusoClinica(d: Date | string | number): PartesData {
  const data = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(data.getTime())) return { ano: NaN, mes: NaN, dia: NaN, hora: NaN, minuto: NaN };
  const p = fmtPartes.formatToParts(data);
  const g = (t: Intl.DateTimeFormatPartTypes) => Number(p.find((x) => x.type === t)?.value ?? "0");
  return { ano: g("year"), mes: g("month") - 1, dia: g("day"), hora: g("hour") % 24, minuto: g("minute") };
}

/** Instante (ms) de um horário de parede no fuso da clínica (mes 0-11). */
export function instanteFusoClinica(ano: number, mes: number, dia: number, hora = 0, minuto = 0): number {
  const comoUtc = Date.UTC(ano, mes, dia, hora, minuto);
  const p = partesFusoClinica(comoUtc);
  const desvio = Date.UTC(p.ano, p.mes, p.dia, p.hora, p.minuto) - comoUtc;
  return comoUtc - desvio;
}

/** Dia "hoje + n" no fuso da clínica: partes, chave YYYY-MM-DD e dia da semana (0=Dom). */
export function diaFusoClinica(n: number) {
  const hoje = partesFusoClinica(Date.now());
  const meioDia = instanteFusoClinica(hoje.ano, hoje.mes, hoje.dia, 12) + n * 86_400_000;
  const p = partesFusoClinica(meioDia);
  const iso = `${p.ano}-${String(p.mes + 1).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
  return { ...p, iso, semana: new Date(Date.UTC(p.ano, p.mes, p.dia)).getUTCDay() };
}

const mesmoDia = (a: PartesData, b: PartesData) =>
  a.ano === b.ano && a.mes === b.mes && a.dia === b.dia;

/** Partes do dia "agora + n dias" no fuso da clínica. */
const diaRelativo = (n: number) => partesFusoClinica(Date.now() + n * 86_400_000);

const dd = (n: number) => String(n).padStart(2, "0");
const invalida = (iso: string) => Number.isNaN(new Date(iso).getTime());

export const fmtCurta = (iso: string) => {
  if (invalida(iso)) return "—";
  const d = partesFusoClinica(iso);
  if (mesmoDia(d, diaRelativo(0))) return "Hoje";
  if (mesmoDia(d, diaRelativo(1))) return "Amanhã";
  return `${d.dia} ${MESES[d.mes]}`;
};

export const fmtHora = (iso: string) => {
  if (invalida(iso)) return "—";
  const d = partesFusoClinica(iso);
  return `${dd(d.hora)}:${dd(d.minuto)}`;
};

export const fmtLonga = (iso: string) => {
  if (invalida(iso)) return "—";
  const d = partesFusoClinica(iso);
  return `${dd(d.dia)} ${MESES[d.mes]} ${d.ano}`;
};

export const fmtQuando = (iso: string) => {
  if (invalida(iso)) return "—";
  const d = partesFusoClinica(iso);
  return `${dd(d.dia)}/${dd(d.mes + 1)}/${d.ano} ${fmtHora(iso)}`;
};

export const fmtTicketData = (iso: string) => {
  if (invalida(iso)) return "—";
  const d = partesFusoClinica(iso);
  if (mesmoDia(d, diaRelativo(0))) return `Hoje às ${fmtHora(iso)}`;
  if (mesmoDia(d, diaRelativo(-1))) return `Ontem às ${fmtHora(iso)}`;
  return `${dd(d.dia)}/${dd(d.mes + 1)}/${d.ano} às ${fmtHora(iso)}`;
};

export const fmtDataBR = (iso: string) => {
  if (invalida(iso)) return "—";
  const d = partesFusoClinica(iso);
  return `${dd(d.dia)}/${dd(d.mes + 1)}/${d.ano}`;
};

const BRL_INTEIRO = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const BRL_CENTAVOS = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * "R$ 150" (inteiro, sem centavos — contrato que telas e parsers já esperam)
 * ou "R$ 149,90". O agrupamento de milhar vem do Intl ("R$ 1.234,56"; a
 * fórmula manual antiga saía "R$ 1234,56"). O Intl usa NBSP após o "R$";
 * normalizamos para o espaço comum para a string ser idêntica à histórica
 * nos valores < 1000.
 */
export const fmtValorBRL = (v: number) =>
  (Number.isInteger(v) ? BRL_INTEIRO : BRL_CENTAVOS).format(v).replace(/[  ]/g, " ");

/* ==================================================================== */
/* Constantes vazias e mapeadores compartilhados pelo store              */
/* ==================================================================== */

export const SESSAO_VAZIA: Sessao = { role: "paciente", nome: "", email: "" };

export const PERFIL_VAZIO: PacientePerfil = {
  nome: "", idade: 0, genero: "", cpf: "", email: "", telefone: "", convenio: "Particular",
  alergias: [], medicamentos: [], tipoSanguineo: "",
};

export const SUPORTE_VAZIO = { id: null as string | null, nome: "Suporte BION" };

export const fmtMensagem = (m: {
  id: string; deId: string; de: string; paraId: string; para: string;
  texto: string; lida: boolean; createdAt: string;
}): Mensagem => ({
  id: m.id,
  deId: m.deId,
  de: m.de,
  paraId: m.paraId,
  para: m.para,
  texto: m.texto,
  lida: m.lida,
  minha: false, // preenchido pelo chamador (precisa do id da sessão)
  quando: fmtTicketData(m.createdAt),
  ts: new Date(m.createdAt).getTime(),
});
