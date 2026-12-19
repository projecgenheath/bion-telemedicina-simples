/**
 * Regras puras do Módulo da Clínica (B2B PR 2):
 *  - validação de cadastro/edição de médicos e agendamento eletivo;
 *  - cálculo de horários livres do médico em um dia civil (São Paulo);
 *  - regra de confirmação de pagamento externo pela recepção;
 *  - serialização estritamente administrativa da consulta (zero dado clínico).
 */

import {
  lerDiasAtendimentoDoCorpo,
  normalizarDiasAtendimento,
  normalizarPausasSemanais,
  type PausaSemanal,
} from "./dias-atendimento";
import {
  diaSemanaDeIso,
  horariosDoDia,
  normalizarGrade,
  type GradeSemana,
} from "./grade-semana";
import { validarCpf } from "./server/validar-perfil";
import { resumoAcessoConsulta, type ResumoAcessoConsultaDTO } from "./acesso-consulta";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATA_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function txt(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function dataCalendarioValida(iso: string): boolean {
  if (!DATA_ISO_RE.test(iso)) return false;
  const [a, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export type ResultadoModulo<T> =
  | { ok: true; dados: T }
  | { ok: false; erro: string; campo?: string };

/* ------------------------------------------------------------------ */
/* Validação de cadastro/vínculo de médico pela clínica                */
/* ------------------------------------------------------------------ */

export type DadosMedicoClinicaPost =
  | {
      modo: "vincular";
      email: string;
      valorCentavos: number | null;
    }
  | {
      modo: "criar";
      nome: string;
      email: string;
      crm: string;
      especialidade: string;
      valorCentavos: number;
    };

function lerValorCentavos(v: unknown): { ok: true; valor: number | null } | { ok: false; erro: string } {
  if (v === undefined || v === null || v === "") return { ok: true, valor: null };
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 10_000_000) {
    return { ok: false, erro: "Informe um valor válido em centavos (zero ou positivo)." };
  }
  return { ok: true, valor: n };
}

export function validarCadastroMedicoClinica(bruto: unknown): ResultadoModulo<DadosMedicoClinicaPost> {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    return { ok: false, erro: "Corpo da requisição inválido." };
  }
  const b = bruto as Record<string, unknown>;
  const modo = txt(b.modo) === "vincular" ? "vincular" : "criar";

  const email = txt(b.email).toLowerCase();
  if (!email || email.length > 160 || !EMAIL_RE.test(email)) {
    return { ok: false, erro: "Informe um e-mail válido do médico.", campo: "email" };
  }

  const valorRes = lerValorCentavos(b.valorCentavos);
  if (!valorRes.ok) {
    return { ok: false, erro: valorRes.erro, campo: "valorCentavos" };
  }

  if (modo === "vincular") {
    return { ok: true, dados: { modo: "vincular", email, valorCentavos: valorRes.valor } };
  }

  const nome = txt(b.nome);
  if (nome.length < 2 || nome.length > 120) {
    return { ok: false, erro: "Informe o nome completo do médico.", campo: "nome" };
  }

  const crm = txt(b.crm);
  if (crm.length < 3 || crm.length > 40) {
    return { ok: false, erro: "Informe o CRM do médico (ex.: CRM/GO 12345).", campo: "crm" };
  }

  const especialidade = txt(b.especialidade);
  if (especialidade.length < 2 || especialidade.length > 80) {
    return { ok: false, erro: "Informe a especialidade do médico.", campo: "especialidade" };
  }

  return {
    ok: true,
    dados: {
      modo: "criar",
      nome,
      email,
      crm,
      especialidade,
      valorCentavos: valorRes.valor ?? 15000,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Validação de atualização de médico / agenda pela clínica            */
/* ------------------------------------------------------------------ */

export type DadosMedicoClinicaPatch = {
  ativo?: boolean;
  valorCentavos?: number | null;
  diasAtendimento?: number[];
  grade?: GradeSemana;
  pausasSemanais?: PausaSemanal[];
};

export function validarPausasSemanais(bruto: unknown): { ok: true; pausas: PausaSemanal[] } | { ok: false; erro: string } {
  if (!Array.isArray(bruto)) return { ok: false, erro: "Pausas semanais devem ser uma lista." };
  const lista: PausaSemanal[] = [];
  for (const item of bruto) {
    if (!item || typeof item !== "object") return { ok: false, erro: "Pausa semanal inválida." };
    const p = item as Record<string, unknown>;
    const dia = Number(p.dia);
    const inicio = txt(p.inicio);
    const fim = txt(p.fim);
    if (!Number.isInteger(dia) || dia < 0 || dia > 6) {
      return { ok: false, erro: "Dia da pausa deve estar entre 0 (Dom) e 6 (Sáb)." };
    }
    if (!HORA_RE.test(inicio) || !HORA_RE.test(fim) || inicio >= fim) {
      return { ok: false, erro: "Horário de pausa inválido (início deve ser menor que fim)." };
    }
    lista.push({ dia, inicio, fim });
  }
  return { ok: true, pausas: lista };
}

export function validarAtualizacaoMedicoClinica(bruto: unknown): ResultadoModulo<DadosMedicoClinicaPatch> {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    return { ok: false, erro: "Corpo da requisição inválido." };
  }
  const b = bruto as Record<string, unknown>;
  const out: DadosMedicoClinicaPatch = {};

  if ("ativo" in b) {
    if (typeof b.ativo !== "boolean") {
      return { ok: false, erro: "Campo ativo deve ser verdadeiro ou falso.", campo: "ativo" };
    }
    out.ativo = b.ativo;
  }

  if ("valorCentavos" in b) {
    const v = lerValorCentavos(b.valorCentavos);
    if (!v.ok) return { ok: false, erro: v.erro, campo: "valorCentavos" };
    out.valorCentavos = v.valor;
  }

  if ("diasAtendimento" in b) {
    const d = lerDiasAtendimentoDoCorpo(b.diasAtendimento);
    if (!d.ok) return { ok: false, erro: "Dias de atendimento inválidos.", campo: "diasAtendimento" };
    out.diasAtendimento = d.dias;
  }

  if ("horariosDisponiveis" in b) {
    const grade = normalizarGrade(b.horariosDisponiveis);
    // Rejeita horários na janela vedada (23:00–23:59)
    const todos = [...grade.padrao, ...Object.values(grade.dias).flat()];
    if (todos.some((h) => h >= "23:00")) {
      return { ok: false, erro: "Não é permitido configurar horários entre 23:00 e 00:00.", campo: "horariosDisponiveis" };
    }
    out.grade = grade;
  }

  if ("pausasSemanais" in b) {
    const p = validarPausasSemanais(b.pausasSemanais);
    if (!p.ok) return { ok: false, erro: p.erro, campo: "pausasSemanais" };
    out.pausasSemanais = p.pausas;
  }

  return { ok: true, dados: out };
}

/* ------------------------------------------------------------------ */
/* Validação de agendamento eletivo pela clínica                       */
/* ------------------------------------------------------------------ */

export type DadosAgendamentoClinica = {
  medicoId: string;
  data: string; // YYYY-MM-DD
  horario: string; // HH:MM
  pacienteNome: string;
  pacienteCpfDigitos: string; // 11 dígitos
  pacienteCpfFormatado: string; // 000.000.000-00
  pacienteDataNascimento: string; // YYYY-MM-DD
};

export function validarAgendamentoClinica(
  bruto: unknown,
  hojeIso?: string,
): ResultadoModulo<DadosAgendamentoClinica> {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    return { ok: false, erro: "Corpo da requisição inválido." };
  }
  const b = bruto as Record<string, unknown>;

  const medicoId = txt(b.medicoId);
  if (!medicoId || medicoId.length > 80) {
    return { ok: false, erro: "Selecione o médico.", campo: "medicoId" };
  }

  const data = txt(b.data);
  if (!dataCalendarioValida(data)) {
    return { ok: false, erro: "Informe uma data válida (AAAA-MM-DD).", campo: "data" };
  }

  const horario = txt(b.horario);
  if (!HORA_RE.test(horario)) {
    return { ok: false, erro: "Informe um horário válido (HH:MM).", campo: "horario" };
  }
  if (horario >= "23:00") {
    return { ok: false, erro: "Não há atendimento entre 23:00 e 00:00.", campo: "horario" };
  }

  const pacienteNome = txt(b.pacienteNome);
  if (pacienteNome.length < 2 || pacienteNome.length > 120) {
    return { ok: false, erro: "Informe o nome completo do paciente.", campo: "pacienteNome" };
  }

  const cpfRes = validarCpf(txt(b.pacienteCpf));
  if (!cpfRes.ok) {
    return { ok: false, erro: cpfRes.erro, campo: "pacienteCpf" };
  }
  const cpfDigitos = cpfRes.valor.replace(/\D/g, "");

  const dn = txt(b.pacienteDataNascimento);
  if (!dataCalendarioValida(dn)) {
    return { ok: false, erro: "Informe uma data de nascimento válida (AAAA-MM-DD).", campo: "pacienteDataNascimento" };
  }
  const anoDn = Number(dn.slice(0, 4));
  const limiteHoje = hojeIso ?? new Date().toISOString().slice(0, 10);
  if (anoDn < 1900 || dn > limiteHoje) {
    return { ok: false, erro: "Data de nascimento fora da faixa permitida.", campo: "pacienteDataNascimento" };
  }

  return {
    ok: true,
    dados: {
      medicoId,
      data,
      horario,
      pacienteNome,
      pacienteCpfDigitos: cpfDigitos,
      pacienteCpfFormatado: cpfRes.valor,
      pacienteDataNascimento: dn,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Cálculo puro de horários livres de um médico em um dia civil        */
/* ------------------------------------------------------------------ */

export function calcularHorariosLivresDia(params: {
  dataIso: string;
  grade: GradeSemana;
  diasAtendimento: unknown;
  pausasSemanais: unknown;
  bloqueado: boolean;
  ocupadosHhmm: Iterable<string>;
  hojeIso?: string;
  horaAtualHhmm?: string;
}): string[] {
  const { dataIso, grade, bloqueado } = params;
  if (!dataCalendarioValida(dataIso) || bloqueado) return [];

  const diaSemana = diaSemanaDeIso(dataIso);
  const dias = normalizarDiasAtendimento(params.diasAtendimento);
  if (dias.length > 0 && !dias.includes(diaSemana)) return [];

  const pausas = normalizarPausasSemanais(params.pausasSemanais).filter((p) => p.dia === diaSemana);
  const ocupados = new Set(params.ocupadosHhmm);
  const ehHoje = params.hojeIso !== undefined && dataIso === params.hojeIso;
  const passado = params.hojeIso !== undefined && dataIso < params.hojeIso;
  if (passado) return [];

  const base = horariosDoDia(grade, diaSemana);
  const livres = base.filter((hhmm) => {
    if (!HORA_RE.test(hhmm) || hhmm >= "23:00") return false;
    if (ocupados.has(hhmm)) return false;
    if (ehHoje && params.horaAtualHhmm && hhmm <= params.horaAtualHhmm) return false;
    if (pausas.some((p) => hhmm >= p.inicio && hhmm < p.fim)) return false;
    return true;
  });

  return [...new Set(livres)].sort();
}

/* ------------------------------------------------------------------ */
/* Regra de confirmação de pagamento externo pela recepção             */
/* ------------------------------------------------------------------ */

export type VereditoConfirmacaoPagamento =
  | { ok: true }
  | { ok: false; erro: string; statusHttp: number };

export function podeConfirmarPagamentoExterno(consulta: {
  cobranca?: string | null;
  status: string;
  pago: boolean;
}): VereditoConfirmacaoPagamento {
  if (consulta.cobranca !== "externa") {
    return {
      ok: false,
      erro: "Esta consulta usa cobrança via Stripe e é confirmada automaticamente pelo pagamento.",
      statusHttp: 400,
    };
  }
  if (consulta.status === "cancelada") {
    return { ok: false, erro: "Não é possível confirmar pagamento de consulta cancelada.", statusHttp: 409 };
  }
  if (consulta.status === "concluida") {
    return { ok: false, erro: "Esta consulta já foi concluída.", statusHttp: 409 };
  }
  if (consulta.pago) {
    return { ok: false, erro: "O pagamento desta consulta já foi confirmado.", statusHttp: 409 };
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Serialização estritamente administrativa (zero dado clínico)        */
/* ------------------------------------------------------------------ */

export type ConsultaAdminClinicaDTO = {
  id: string;
  data: string; // YYYY-MM-DD (São Paulo)
  horario: string; // HH:MM (São Paulo)
  dataInicio: string; // ISO
  status: string;
  cobranca: string;
  pago: boolean;
  pagamentoConfirmadoEm: string | null;
  valorCentavos: number;
  medico: {
    id: string;
    nome: string;
    crm: string;
    especialidade: string;
  };
  paciente: {
    id: string | null;
    nome: string;
    cpfMascarado: string;
    dataNascimento: string | null;
  };
  acesso?: ResumoAcessoConsultaDTO;
};

export function serializarConsultaAdminClinica(entrada: {
  id: string;
  data: string;
  horario: string;
  dataInicio: Date | string;
  status: string;
  cobranca?: string | null;
  pago: boolean;
  pagamentoConfirmadoEm?: Date | string | null;
  valorReais: number;
  medico: { id: string; nome: string; crm: string; especialidade: string };
  paciente: { id: string | null; nome: string; cpfMascarado: string; dataNascimento: string | null };
  acesso?: ResumoAcessoConsultaDTO;
}): ConsultaAdminClinicaDTO {
  // Retorno construído por whitelist explícita: nunca repassa motivoConsulta,
  // resumoMedico, evolução, anamnese, receitas, atestados ou CPF em claro.
  return {
    id: entrada.id,
    data: entrada.data,
    horario: entrada.horario,
    dataInicio:
      entrada.dataInicio instanceof Date ? entrada.dataInicio.toISOString() : entrada.dataInicio,
    status: entrada.status,
    cobranca: entrada.cobranca ?? "externa",
    pago: entrada.pago,
    pagamentoConfirmadoEm: entrada.pagamentoConfirmadoEm
      ? entrada.pagamentoConfirmadoEm instanceof Date
        ? entrada.pagamentoConfirmadoEm.toISOString()
        : entrada.pagamentoConfirmadoEm
      : null,
    valorCentavos: Math.round((entrada.valorReais || 0) * 100),
    medico: {
      id: entrada.medico.id,
      nome: entrada.medico.nome,
      crm: entrada.medico.crm,
      especialidade: entrada.medico.especialidade,
    },
    paciente: {
      id: entrada.paciente.id,
      nome: entrada.paciente.nome,
      cpfMascarado: entrada.paciente.cpfMascarado,
      dataNascimento: entrada.paciente.dataNascimento,
    },
    ...(entrada.acesso ? { acesso: entrada.acesso } : { acesso: resumoAcessoConsulta(null) }),
  };
}
