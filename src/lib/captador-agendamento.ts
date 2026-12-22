/**
 * Captadores (PR 4) — regras puras da página exclusiva do captador logado:
 * validação do agendamento de paciente sem conta, proteção da carteira de
 * 12 meses (VinculoCaptadorPaciente), agenda livre dos médicos ativos e
 * serialização por WHITELIST LGPD das consultas do captador.
 *
 * Isomórfico (sem banco e sem "server-only"): usado pelas APIs
 * /api/captador/*, pelo painel do captador e pelos testes unitários.
 *
 * Decisão do Alisson (22/12/2026): a página exclusiva é só para o captador
 * autenticado e aprovado agendar pacientes — não é link público.
 */

import { validarCpf, validarTelefone } from "./server/validar-perfil";
import { resumoAcessoConsulta, type ResumoAcessoConsultaDTO } from "./acesso-consulta";
import {
  COMISSAO_CAPTADOR_BPS,
  comissaoCaptadorCentavos,
  vinculoVigente,
  type StatusVinculoCaptador,
} from "./captadores-modelo";

const DATA_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Horizonte da agenda mostrada ao captador (hoje + 14 dias, São Paulo). */
export const HORIZONTE_AGENDA_CAPTADOR_DIAS = 14;

/** Mensagem neutra do bloqueio de carteira: não revela qual é o outro captador. */
export const ERRO_PACIENTE_VINCULADO_OUTRO_CAPTADOR =
  "Este paciente já possui vínculo ativo com outro captador na plataforma.";

export function dataCalendarioValidaCaptador(iso: string): boolean {
  if (!DATA_ISO_RE.test(iso)) return false;
  const [a, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function txt(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim() : "";
}

export type DadosAgendamentoCaptador = {
  medicoId: string;
  data: string; // AAAA-MM-DD (São Paulo)
  horario: string; // HH:MM (São Paulo)
  nomeCompleto: string;
  cpfDigitos: string;
  dataNascimento: string; // AAAA-MM-DD
  telefone: string | null;
};

export type ResultadoValidacaoAgendamentoCaptador =
  | { ok: true; dados: DadosAgendamentoCaptador }
  | { ok: false; erro: string; campo?: string };

/**
 * Valida o corpo de POST /api/captador/consultas. Só dados mínimos do paciente
 * sem conta: nome, CPF, data de nascimento e telefone (opcional). Campos
 * clínicos (queixa, motivo, observações) não são aceitos nem lidos.
 */
export function validarAgendamentoCaptador(
  bruto: unknown,
  hojeIso?: string,
): ResultadoValidacaoAgendamentoCaptador {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    return { ok: false, erro: "Corpo da requisição inválido." };
  }
  const b = bruto as Record<string, unknown>;

  const medicoId = txt(b.medicoId);
  if (!medicoId || medicoId.length > 80) {
    return { ok: false, erro: "Selecione o médico.", campo: "medicoId" };
  }

  const data = txt(b.data);
  if (!dataCalendarioValidaCaptador(data)) {
    return { ok: false, erro: "Informe uma data válida (AAAA-MM-DD).", campo: "data" };
  }

  const horario = txt(b.horario);
  if (!HORA_RE.test(horario)) {
    return { ok: false, erro: "Informe um horário válido (HH:MM).", campo: "horario" };
  }
  if (horario >= "23:00") {
    return { ok: false, erro: "Não há atendimento entre 23:00 e 00:00.", campo: "horario" };
  }

  const nomeCompleto = txt(b.nomeCompleto);
  if (nomeCompleto.length < 2 || nomeCompleto.length > 120 || !/\p{L}/u.test(nomeCompleto)) {
    return { ok: false, erro: "Informe o nome completo do paciente.", campo: "nomeCompleto" };
  }

  const cpfBruto = txt(b.cpf);
  if (!cpfBruto) {
    return { ok: false, erro: "Informe o CPF do paciente.", campo: "cpf" };
  }
  const cpfRes = validarCpf(cpfBruto);
  if (!cpfRes.ok || !cpfRes.valor) {
    return { ok: false, erro: cpfRes.ok ? "Informe o CPF do paciente." : cpfRes.erro, campo: "cpf" };
  }
  const cpfDigitos = cpfRes.valor.replace(/\D/g, "");

  const dataNascimento = txt(b.dataNascimento);
  if (!dataCalendarioValidaCaptador(dataNascimento)) {
    return { ok: false, erro: "Informe uma data de nascimento válida (AAAA-MM-DD).", campo: "dataNascimento" };
  }
  const limiteHoje = hojeIso ?? new Date().toISOString().slice(0, 10);
  if (Number(dataNascimento.slice(0, 4)) < 1900 || dataNascimento > limiteHoje) {
    return { ok: false, erro: "Data de nascimento fora da faixa permitida.", campo: "dataNascimento" };
  }

  let telefone: string | null = null;
  const telBruto = txt(b.telefone);
  if (telBruto) {
    const telRes = validarTelefone(telBruto);
    if (!telRes.ok) return { ok: false, erro: telRes.erro, campo: "telefone" };
    let d = telRes.valor.replace(/\D/g, "");
    if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
    telefone = d || null;
  }

  return {
    ok: true,
    dados: { medicoId, data, horario, nomeCompleto, cpfDigitos, dataNascimento, telefone },
  };
}

/* ------------------------------------------------------------------ */
/* Carteira de 12 meses (VinculoCaptadorPaciente)                       */
/* ------------------------------------------------------------------ */

export type VinculoCarteiraResumo = {
  id: string;
  captadorId: string;
  status: string;
  expiraEm: Date | null;
  reservadoEm: Date;
};

export type DecisaoCarteira =
  | { tipo: "bloqueado_outro_captador" }
  | { tipo: "reusar_ativo"; vinculoId: string }
  | { tipo: "reusar_reserva"; vinculoId: string }
  | { tipo: "criar_reserva" };

/**
 * Decide o vínculo do paciente (por cpfHash) para um agendamento do captador:
 *  - vínculo ATIVO e não expirado de OUTRO captador → bloqueia (409);
 *  - vínculo ATIVO e não expirado do MESMO captador → reutiliza;
 *  - senão, reserva "reservado" já existente do MESMO captador → reutiliza;
 *  - senão → cria reserva "reservado" (ativada por 12 meses no 1º pagamento, PR 7).
 * Vínculo "ativo" com expiraEm vencido não vale mais (não bloqueia ninguém).
 */
export function decidirVinculoCarteira(
  vinculos: readonly VinculoCarteiraResumo[],
  captadorId: string,
  agora: Date = new Date(),
): DecisaoCarteira {
  const ativosVigentes = vinculos.filter((v) => vinculoVigente(v, agora));
  if (ativosVigentes.some((v) => v.captadorId !== captadorId)) {
    return { tipo: "bloqueado_outro_captador" };
  }
  const ativoProprio = ativosVigentes.find((v) => v.captadorId === captadorId);
  if (ativoProprio) return { tipo: "reusar_ativo", vinculoId: ativoProprio.id };

  const reservaPropria = vinculos
    .filter((v) => v.captadorId === captadorId && v.status === "reservado")
    .sort((a, b) => b.reservadoEm.getTime() - a.reservadoEm.getTime())[0];
  if (reservaPropria) return { tipo: "reusar_reserva", vinculoId: reservaPropria.id };

  return { tipo: "criar_reserva" };
}

/** Status do vínculo mostrado ao captador (ativo vencido aparece como expirado). */
export function statusVinculoParaExibicao(
  v: { status: string; expiraEm: Date | null } | null | undefined,
  agora: Date = new Date(),
): StatusVinculoCaptador | "sem_vinculo" {
  if (!v) return "sem_vinculo";
  if (v.status === "ativo" && !vinculoVigente(v, agora)) return "expirado";
  if (v.status === "reservado" || v.status === "ativo" || v.status === "expirado" || v.status === "cancelado") {
    return v.status;
  }
  return "sem_vinculo";
}

/* ------------------------------------------------------------------ */
/* Whitelist LGPD das consultas do captador                            */
/* ------------------------------------------------------------------ */

export type StatusPagamentoCaptador = "aguardando_pagamento" | "pago" | "cancelada";

export type ConsultaCaptadorDTO = {
  id: string;
  data: string;
  horario: string;
  dataInicio: string;
  status: string;
  pagamento: StatusPagamentoCaptador;
  valorCentavos: number;
  medico: { id: string; nome: string; crm: string; especialidade: string };
  paciente: { nome: string; cpfFinal: string };
  vinculo: { status: StatusVinculoCaptador | "sem_vinculo"; expiraEm: string | null };
  acesso: ResumoAcessoConsultaDTO;
  comissaoPrevistaCentavos: number;
};

export type LinhaConsultaCaptador = {
  id: string;
  dataInicio: Date;
  status: string;
  pago: boolean;
  valor: number;
  especialidade: string;
  medico: { id: string; nome: string; perfilMedico: { crm: string; especialidade: string } | null };
  pacienteSemConta: { nomeCompleto: string; cpfUltimos4: string | null } | null;
  vinculoCaptador: { status: string; expiraEm: Date | null } | null;
  acessoConsulta: {
    expiraEm: Date;
    revogadoEm: Date | null;
    bloqueadoAte: Date | null;
    tentativasFalhas: number;
    ultimoAcessoEm: Date | null;
  } | null;
  captadorId?: string | null;
  comissoesCaptador?: { captadorId?: string; valorCentavos: number; status: string }[];
};

function dataIsoSp(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function horaSp(d: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(d)
    .replace("24:", "00:");
}

/** "•••.•••.•••-12" a partir só dos 4 últimos dígitos guardados. */
export function cpfFinalMascarado(ultimos4: string | null | undefined): string {
  return ultimos4 && /^\d{4}$/.test(ultimos4) ? `•••.•••.•••-${ultimos4}` : "•••.•••.•••-••";
}

export function statusPagamentoCaptador(c: { status: string; pago: boolean }): StatusPagamentoCaptador {
  if (c.status === "cancelada") return "cancelada";
  return c.pago ? "pago" : "aguardando_pagamento";
}

/**
 * Monta o item da lista do captador por WHITELIST ESTRITA: só copia os campos
 * administrativos listados. Nunca inclui prontuário, evolução, queixa,
 * prescrições, atestados, CPF em claro, cpfCifrado ou cpfHash.
 */
export function serializarConsultaCaptador(l: LinhaConsultaCaptador, agora: Date = new Date()): ConsultaCaptadorDTO {
  const valorCentavos = Math.round((l.valor ?? 0) * 100);
  const comissao = l.comissoesCaptador?.[0];
  return {
    id: l.id,
    data: dataIsoSp(l.dataInicio),
    horario: horaSp(l.dataInicio),
    dataInicio: l.dataInicio.toISOString(),
    status: l.status,
    pagamento: statusPagamentoCaptador(l),
    valorCentavos,
    medico: {
      id: l.medico.id,
      nome: l.medico.nome,
      crm: l.medico.perfilMedico?.crm ?? "",
      especialidade: l.medico.perfilMedico?.especialidade ?? l.especialidade,
    },
    paciente: {
      nome: l.pacienteSemConta?.nomeCompleto ?? "Paciente",
      cpfFinal: cpfFinalMascarado(l.pacienteSemConta?.cpfUltimos4),
    },
    vinculo: {
      status: statusVinculoParaExibicao(l.vinculoCaptador, agora),
      expiraEm: l.vinculoCaptador?.expiraEm ? l.vinculoCaptador.expiraEm.toISOString() : null,
    },
    acesso: resumoAcessoConsulta(l.acessoConsulta, agora),
    // Paga usa a comissão registrada (sem registro, estornada ou de outro
    // captador = 0); só a consulta ainda não paga mostra estimativa.
    comissaoPrevistaCentavos:
      l.status === "cancelada" || comissao?.status === "estornada" || (comissao && comissao.captadorId !== l.captadorId)
        ? 0
        : comissao
          ? comissao.valorCentavos
          : l.pago
            ? 0
            : comissaoCaptadorCentavos(valorCentavos, COMISSAO_CAPTADOR_BPS),
  };
}

/** Campos que NUNCA podem aparecer em resposta de /api/captador/*. */
export const CAMPOS_PROIBIDOS_CAPTADOR: readonly string[] = [
  "cpf",
  "cpfCifrado",
  "cpfHash",
  "motivoConsulta",
  "motivo",
  "queixa",
  "resumoMedico",
  "evolucao",
  "anamnese",
  "documentos",
  "prescricoes",
  "receitas",
  "atestados",
  "prontuario",
  "tokenHash",
  "dataNascimento",
];

/** Lista os caminhos de campos proibidos encontrados (recursivo). Vazio = ok. */
export function encontrarCamposProibidos(valor: unknown, caminho = ""): string[] {
  if (Array.isArray(valor)) return valor.flatMap((v, i) => encontrarCamposProibidos(v, `${caminho}[${i}]`));
  if (!valor || typeof valor !== "object") return [];
  const achados: string[] = [];
  for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
    const p = caminho ? `${caminho}.${k}` : k;
    if (CAMPOS_PROIBIDOS_CAPTADOR.includes(k)) achados.push(p);
    achados.push(...encontrarCamposProibidos(v, p));
  }
  return achados;
}
