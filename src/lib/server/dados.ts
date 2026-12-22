import "server-only";
import { adminVeAnamnese, consultaParaPapel, documentoParaPapel } from "@/lib/privacidade-consulta";
import { instanteNoFuso, partesNoFuso } from "./fuso";
import { normalizarTipoAtendimento } from "@/lib/bion-tipos";
import { normalizarGrade } from "@/lib/grade-semana";
import { normalizarDiasAtendimento, normalizarPausasSemanais } from "@/lib/dias-atendimento";
import { broadcastCanal } from "@/lib/supabase/broadcast";
import { after } from "next/server";
import { topicoNotificacoesUsuario } from "./usuario-canal";
import { db } from "@/lib/db";
import { notasReais } from "./notas-medico";
import type { Prisma } from "@prisma/client";
import type { UsuarioSessao } from "./auth";
import { whereArquivosVisiveis } from "./arquivos-acesso";
import { ehSessaoCpf, whereConsultasDoPaciente, whereDocumentosDoPaciente } from "./sessao-paciente-cpf";
import { CONSULTA_ABRE_HISTORICO, idsPacientesVinculados } from "./vinculo-medico-paciente";
import { arquivoParaAdmin, auditoriaParaAdmin } from "@/lib/mascara-admin";
import { alturaCanonica, pesoCanonico } from "@/lib/medidas-paciente";
import { dataNascimentoParaIso, idadeDeNascimento } from "@/lib/idade";
import { codigoVerificacaoOuNulo } from "./verificacao-documento";
import { IDS_DEMO, ehContaDemo, foraDemo } from "@/lib/contas-demo";

/* ------------------------------------------------------------------ */
/* Utilitários de data (rótulos do cliente: "Hoje", "Amanhã", "12 Dez") */
/* ------------------------------------------------------------------ */

// P2 (2026-09): exportado para a validação estrita do agendamento
// (POST /api/consultas) reusar a MESMA lista — sem risco de drift.
export const MESES = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

/**
 * Converte rótulos de data usados pela interface + hora "HH:MM" em Date.
 * Aceita: "Hoje", "Amanhã", "12 Dez", "12 Dez 2026", "2025-12-18", "18/12/2025".
 *
 * Fuso (2026-09): data e hora são horário de parede de America/Sao_Paulo,
 * independente do fuso do processo (Vercel = UTC). "Hoje"/"Amanhã" também são
 * relativos ao dia em São Paulo. Ex.: ("2026-10-01", "14:00") → 2026-10-01T17:00:00.000Z.
 * `agora` só existe para teste.
 */
export function parseDataHora(data: string, hora: string, agora: Date = new Date()): Date {
  const [hhBruto, mmBruto] = (hora || "09:00").split(":").map((n) => parseInt(n, 10));
  const hh = Number.isFinite(hhBruto) ? hhBruto : 9;
  const mm = Number.isFinite(mmBruto) ? mmBruto : 0;

  const hoje = partesNoFuso(agora);
  let ano = hoje.ano;
  let mes = hoje.mes; // 1–12
  let dia = hoje.dia;

  const rotulo = (data || "").trim();
  const lower = rotulo.toLowerCase();

  if (lower === "hoje") {
    // mantém a data de hoje (em São Paulo)
  } else if (lower === "amanhã" || lower === "amanha") {
    dia += 1; // normalizado por instanteNoFuso (Date.UTC)
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(rotulo)) {
    [ano, mes, dia] = rotulo.split("-").map((n) => parseInt(n, 10));
  } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(rotulo)) {
    [dia, mes, ano] = rotulo.split("/").map((n) => parseInt(n, 10));
  } else {
    // "12 Dez" ou "12 Dez 2026"
    const partes = rotulo.split(/\s+/);
    if (partes.length >= 2) {
      const d = parseInt(partes[0], 10);
      const mesIdx = MESES.findIndex((m) => m.toLowerCase() === partes[1]?.toLowerCase());
      if (Number.isFinite(d) && mesIdx >= 0) {
        let a = hoje.ano;
        if (partes[2] && /^\d{4}$/.test(partes[2])) {
          a = parseInt(partes[2], 10);
        } else {
          // se a data ficaria muito no passado, assume próximo ano
          const tentativa = instanteNoFuso(a, mesIdx + 1, d, hh, mm);
          if (tentativa.getTime() < agora.getTime() - 7 * 86400000) a += 1;
        }
        ano = a;
        mes = mesIdx + 1;
        dia = d;
      }
    }
  }
  return instanteNoFuso(ano, mes, dia, hh, mm);
}

/* ------------------------------------------------------------------ */
/* Resolução de relacionamentos                                        */
/* ------------------------------------------------------------------ */
/* Nota (hardening): relacionamentos usam IDs (medicoId/pacienteId).
 * Nunca resolva usuários por nome — dois usuários podem ter o mesmo nome. */

/** "R$ 150" | "150" | 150 → 150 (reais, float) */
export function parseValor(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return 0;
  const limpo = v.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", ".");
  const n = parseFloat(limpo);
  return Number.isFinite(n) ? n : 0;
}

export function slugEmail(nome: string, dominio: string): string {
  const slug = nome
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "");
  return `${slug || "usuario"}@${dominio}`;
}

/* ------------------------------------------------------------------ */
/* Carregamento filtrado por papel (bootstrap / estado fresco)         */
/* ------------------------------------------------------------------ */

// Vínculo médico ↔ paciente (03/12/2026): só consulta PAGA e não cancelada
// abre o histórico (pacientes, documentos e arquivos do paciente). Regra em
// lib/vinculo-medico-paciente-logica.ts.
async function idsPacientesDoMedico(medicoId: string): Promise<string[]> {
  return idsPacientesVinculados(medicoId);
}

/* ------------------------------------------------------------------ */
/* Mapeadores wire (FASE 2) — FONTE ÚNICA da forma das entidades:      */
/* usados pelo carregarDados (bootstrap/estado fresco) E pelas         */
/* respostas delta das mutações (rotas leves — auditoria front-end).   */
/* ------------------------------------------------------------------ */

export type ConsultaComNomes = Prisma.ConsultaGetPayload<{
  include: { medico: { select: { nome: true } }; paciente: { select: { nome: true } } };
}>;

/** Prazo (dias corridos depois da consulta) para o paciente pedir reembolso de uma falta. */
export const REEMBOLSO_MANUAL_PRAZO_DIAS = 7;

/** Até quando o paciente pode pedir reembolso de uma falta. */
export function prazoReembolsoManual(dataInicio: Date): Date {
  return new Date(dataInicio.getTime() + REEMBOLSO_MANUAL_PRAZO_DIAS * 24 * 3600_000);
}

/**
 * Includes para o wire: se houve falta do paciente e, para consultas em
 * aguardando_reagendamento, o motivo (evento mais recente: médico cancelou,
 * falha técnica ou falta do médico).
 */
export const includeFaltaWire = {
  // corrigidoEm nulo: o evento corrigido pelo admin não vale mais (migração 20261006d).
  where: { tipo: { in: ["falta_paciente", "falha_tecnica", "cancelada"] }, corrigidoEm: null },
  select: { tipo: true, motivo: true },
  orderBy: { em: "desc" },
  take: 20,
} satisfies Prisma.EventoConsultaFindManyArgs;

export type MotivoReagendamento = "medico_cancelou" | "falha_tecnica" | "falta_medico";

/** Por que a consulta está em aguardando_reagendamento (eventos em ordem decrescente). */
export function motivoReagendamentoDe(
  status: string,
  eventos: { tipo: string; motivo: string }[],
): MotivoReagendamento | null {
  if (status !== "aguardando_reagendamento") return null;
  const ev = eventos.find((e) => e.tipo === "falha_tecnica" || e.tipo === "cancelada");
  if (!ev) return null;
  if (ev.tipo === "falha_tecnica") return ev.motivo === "falta_medico" ? "falta_medico" : "falha_tecnica";
  return ev.motivo === "agenda_cancelada" ? "medico_cancelou" : null;
}
export const includePagamentoReembolsoWire = {
  select: {
    reembolsos: {
      where: { origem: "manual" },
      select: { status: true, respostaAdmin: true },
      orderBy: { criadoEm: "desc" as const },
      take: 1,
    },
  },
} as const;

type ExtrasReembolsoWire = {
  eventos?: { tipo: string; motivo: string }[];
  pagamento?: { reembolsos?: { status: string; respostaAdmin: string | null }[] } | null;
};

/** Reserva de remarcação paga (RemarcacaoPendente) — só os campos do wire. */
type ReservaRemarcacaoRow = { novaData: Date; expiraEm: Date; multaCentavos: number; status: string };

/** Include das reservas VIGENTES (pendente e dentro do prazo) para o wire. */
export function includeReservaVigente(agora: Date = new Date()) {
  return {
    where: { status: "pendente", expiraEm: { gt: agora } },
    select: { novaData: true, expiraEm: true, multaCentavos: true, status: true },
    orderBy: { criadoEm: "desc" as const },
    take: 1,
  };
}

export function consultaWire(c: ConsultaComNomes & { remarcacoes?: ReservaRemarcacaoRow[] } & ExtrasReembolsoWire) {
  const falta = Boolean(c.eventos?.some((e) => e.tipo === "falta_paciente"));
  const pedido = c.pagamento?.reembolsos?.[0];
  // Remarcação com multa aguardando pagamento: a data que vale continua sendo
  // dataInicio; novaData fica "reservada" até o pagamento ser aprovado.
  const reserva = c.remarcacoes?.find((r) => r.status === "pendente" && r.expiraEm.getTime() > Date.now());
  return {
    id: c.id,
    medicoId: c.medicoId,
    medico: c.medico.nome,
    pacienteId: c.pacienteId,
    paciente: c.paciente.nome,
    especialidade: c.especialidade,
    dataInicio: c.dataInicio.toISOString(),
    status: c.status,
    motivoConsulta: c.motivoConsulta ?? undefined,
    motivoCancelamento: c.motivoCancelamento ?? undefined,
    resumoMedico: c.resumoMedico ?? undefined,
    valor: c.valor,
    pago: c.pago,
    remarcada: c.remarcada || undefined,
    remarcacaoPendente: reserva
      ? {
          novaData: reserva.novaData.toISOString(),
          expiraEm: reserva.expiraEm.toISOString(),
          multaCentavos: reserva.multaCentavos,
          status: "pendente" as const,
        }
      : null,
    // Falta do paciente: sem reembolso automático; ele pode pedir até podePedirAte.
    falta,
    reembolsoManual: pedido ? { status: pedido.status, respostaAdmin: pedido.respostaAdmin } : null,
    podePedirAte: falta ? prazoReembolsoManual(c.dataInicio).toISOString() : null,
    // Só em aguardando_reagendamento: por que o paciente precisa remarcar ou pedir reembolso.
    motivoReagendamento: motivoReagendamentoDe(c.status, c.eventos ?? []),
    retornoSugeridoEm: c.retornoSugeridoEm ? c.retornoSugeridoEm.toISOString() : null,
    // Colunas da migração 20261019b (#64), já em produção.
    tipoAtendimento: normalizarTipoAtendimento(c.tipoAtendimento),
    consultaOrigemId: c.consultaOrigemId ?? null,
  };
}

export type DocumentoComNomes = Prisma.DocumentoGetPayload<{
  include: {
    medico: { select: { nome: true; perfilMedico: { select: { crm: true } } } };
    paciente: { select: { nome: true; perfilPaciente: { select: { cpf: true; dataNascimento: true } } } };
  };
}>;

export function documentoWire(d: DocumentoComNomes) {
  return {
    id: d.id,
    tipo: d.tipo,
    titulo: d.titulo,
    conteudo: d.conteudo,
    medico: d.medico.nome,
    medicoId: d.medicoId,
    paciente: d.paciente.nome,
    // Melhoria nº 6 (auditoria médica): identificação formal para a via
    // impressa (PDF) — CRM do emissor e CPF/nascimento do paciente, que já
    // existiam nos cadastros (PerfilMedico.crm, PerfilPaciente) mas não
    // chegavam ao documento. Vazio/ausente no cadastro = campo omitido.
    medicoCrm: d.medico.perfilMedico?.crm || undefined,
    pacienteCpf: d.paciente.perfilPaciente?.cpf || undefined,
    pacienteNascimento: dataNascimentoParaIso(d.paciente.perfilPaciente?.dataNascimento) ?? undefined,
    // M-9 da auditoria: identificador do paciente no wire — o nome duplicado
    // (homônimos) não pode mais misturar documentos de pessoas diferentes.
    pacienteId: d.pacienteId,
    // A7 da auditoria do paciente: consulta de emissão (gravada desde o B-12)
    // — sem ela o cliente atribuía o documento por janela calculada sobre o
    // texto localizado da data, e ele caía na consulta errada.
    consultaId: d.consultaId,
    medicamento: d.medicamento,
    posologia: d.posologia,
    duracao: d.duracao,
    observacoes: d.observacoes,
    cid: d.cid,
    controlado: d.controlado,
    // Item 26 (auditoria de melhorias): código de verificação pública da
    // via (id + HMAC do servidor) — impresso nos PDFs e conferido em
    // /verificar/[codigo] sem expor dado clínico. Calculado na leitura:
    // documentos antigos ganham código sem migração nenhuma.
    codigoVerificacao: codigoVerificacaoOuNulo(d.id), // null sem BION_VERIFICACAO_SEGREDO (preview)
    // 20261103a: emitido | cancelado (cancelado nunca é apagado).
    status: d.status === "cancelado" ? ("cancelado" as const) : ("emitido" as const),
    canceladoEm: d.canceladoEm ? d.canceladoEm.toISOString() : null,
    createdAt: d.createdAt.toISOString(),
  };
}

export type ArquivoRow = Prisma.ArquivoGetPayload<Record<string, never>>;

export function arquivoWire(a: ArquivoRow) {
  return {
    id: a.id,
    nome: a.nome,
    tipo: a.tipo,
    tamanhoKb: a.tamanhoKb,
    enviadoPor: a.enviadoPor,
    consulta: a.consulta,
    storagePath: (a as { storagePath?: string | null }).storagePath ?? null,
    pacienteId: a.pacienteId ?? null,
    createdAt: a.createdAt.toISOString(),
  };
}

export type AvaliacaoComNomes = Prisma.AvaliacaoGetPayload<{
  include: {
    paciente: { select: { id: true; nome: true } };
    medico: { select: { id: true; nome: true; perfilMedico: { select: { especialidade: true } } } };
  };
}>;

export function avaliacaoWire(a: AvaliacaoComNomes) {
  return {
    id: a.id,
    paciente: a.paciente.nome,
    // B-6: identificadores para filtrar por ID (nunca por nome — homônimos).
    pacienteId: a.paciente.id,
    medicoId: a.medico.id,
    medico: a.medico.nome,
    especialidade: a.medico.perfilMedico?.especialidade ?? "",
    nota: a.nota,
    comentario: a.comentario ?? undefined,
    pontualidade: a.pontualidade ?? undefined,
    atencao: a.atencao ?? undefined,
    clareza: a.clareza ?? undefined,
    createdAt: a.createdAt.toISOString(),
  };
}

export type TicketComUsuario = Prisma.TicketGetPayload<{
  include: { usuario: { select: { nome: true } } };
}>;

export function ticketWire(t: TicketComUsuario) {
  return {
    id: t.id,
    usuario: t.usuario.nome,
    perfil: t.perfil,
    assunto: t.assunto,
    categoria: t.categoria,
    mensagem: t.mensagem,
    status: t.status,
    resposta: t.resposta ?? undefined,
    respondidoPor: t.respondidoPor ?? undefined,
    dataResposta: t.dataResposta ? t.dataResposta.toISOString() : undefined,
    createdAt: t.createdAt.toISOString(),
  };
}

export type ConsentimentoComPaciente = Prisma.ConsentimentoGetPayload<{
  include: { paciente: { select: { nome: true } } };
}>;

export function consentimentoWire(c: ConsentimentoComPaciente) {
  return {
    id: c.id,
    paciente: c.paciente?.nome ?? c.quem,
    quem: c.quem,
    perfil: c.perfil.toLowerCase(),
    finalidade: c.finalidade,
    documentos: c.documentos,
    aceito: c.aceito,
    createdAt: c.createdAt.toISOString(),
  };
}

export type PerfilMedicoComUser = Prisma.PerfilMedicoGetPayload<{
  include: { user: { select: { id: true, nome: true } } };
}>;

export function medicoWire(m: PerfilMedicoComUser, nota: { avaliacao: number; numAvaliacoes: number } = { avaliacao: 0, numAvaliacoes: 0 }) {
  return {
    id: m.userId,
    nome: m.user.nome,
    crm: m.crm,
    especialidade: m.especialidade,
    subespecialidades: JSON.parse(m.subespecialidades || "[]") as string[],
    valor: m.valor,
    // Só avaliações reais (tabela `avaliacao`), nunca o valor do seed.
    avaliacao: nota.avaliacao,
    numAvaliacoes: nota.numAvaliacoes,
    formacao: m.formacao,
    experiencia: m.experiencia,
    idiomas: JSON.parse(m.idiomas || "[]") as string[],
    bio: m.bio,
    foto: m.foto ?? undefined,
    status: m.status,
    // Grade por dia da semana (lib/grade-semana): horariosDisponiveis segue
    // sendo o PADRÃO (array, tipo inalterado p/ clientes antigos) e
    // horariosPorDia traz as listas próprias de cada dia ({} = grade plana).
    horariosDisponiveis: normalizarGrade(m.horariosDisponiveis).padrao,
    horariosPorDia: normalizarGrade(m.horariosDisponiveis).dias,
    diasAtendimento: normalizarDiasAtendimento(m.diasAtendimento),
    pausasSemanais: normalizarPausasSemanais(m.pausasSemanais),
  };
}

export type UserComPerfilPaciente = Prisma.UserGetPayload<{
  include: { perfilPaciente: true };
}>;

/** Máscara de CPF para listagens clínicas (médico vê só finais). */
function mascararCpf(cpf: string): string {
  const d = cpf.replace(/\D/g, "");
  if (d.length < 4) return cpf ? "***" : "";
  return `***.***.***-${d.slice(-2)}`;
}

/** Médico: telefone com só os 2 últimos dígitos ("(**) *****-**21"), como o CPF (***.***.***-XX). */
export function mascararTelefoneMedico(tel: string): string {
  const d = tel.replace(/\D/g, "");
  if (!d) return "";
  if (d.length < 4) return "***";
  return `(**) *****-**${d.slice(-2)}`;
}

/** Admin: CPF com só os dígitos do meio ("***.456.789-**"). */
export function mascararCpfAdmin(cpf: string): string {
  const d = cpf.replace(/\D/g, "");
  if (!d) return "";
  if (d.length !== 11) return "***";
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

/** Admin: telefone com só os 4 últimos dígitos ("(**) *****-4321"). */
export function mascararTelefoneAdmin(tel: string): string {
  const d = tel.replace(/\D/g, "");
  if (!d) return "";
  if (d.length < 8) return "****";
  return `(**) *****-${d.slice(-4)}`;
}

/**
 * Wire de paciente na listagem.
 * `mascarar: true` (médico) omite e-mail e mascara CPF e telefone (2 finais) — P2 minimização de PII.
 * A data de nascimento vai para o médico: a lista dele já vem restrita aos
 * pacientes vinculados (idsPacientesDoMedico), e o dado é clínico (idade exata).
 */
export function pacienteWire(p: UserComPerfilPaciente, opts?: { mascarar?: boolean; admin?: boolean }) {
  const cpf = p.perfilPaciente?.cpf ?? "";
  const telefone = p.perfilPaciente?.telefone ?? "";
  const nascimento = dataNascimentoParaIso(p.perfilPaciente?.dataNascimento);
  // LGPD (minimização): o painel do admin recebe CPF, telefone e nascimento
  // MASCARADOS já no servidor. O valor completo só sai por
  // POST /api/admin/pacientes/[id]/revelar (com motivo, registrado na auditoria).
  const admin = !!opts?.admin;
  return {
    id: p.id,
    nome: p.nome,
    email: opts?.mascarar ? "" : p.email,
    telefone: admin ? mascararTelefoneAdmin(telefone) : opts?.mascarar ? mascararTelefoneMedico(telefone) : telefone,
    cpf: opts?.mascarar ? mascararCpf(cpf) : admin ? mascararCpfAdmin(cpf) : cpf,
    idade: p.perfilPaciente ? idadeDoPerfil(p.perfilPaciente) : 0,
    /** M4: "YYYY-MM-DD" (dia de calendário) ou null. Também vai para o médico vinculado. Admin: null (só o ano). */
    dataNascimento: admin ? null : nascimento,
    ...(admin ? { anoNascimento: nascimento ? Number(nascimento.slice(0, 4)) : null, piiMascarado: true as const } : {}),
    genero: p.perfilPaciente?.genero ?? "",
    convenio: p.perfilPaciente?.convenio ?? "Particular",
    status: p.status as "ativo" | "inativo",
    desde: p.createdAt.toISOString(),
  };
}

export type ExameRow = Prisma.ExameLaboratorialGetPayload<Record<string, never>>;

export function exameWire(e: ExameRow) {
  return {
    id: e.id,
    titulo: e.titulo,
    dataColeta: e.dataColeta.toISOString(),
    itens: JSON.parse(e.itens || "[]") as { nome: string; valor: number; unidade: string; refMin?: number; refMax?: number }[],
    arquivoNome: e.arquivoNome ?? undefined,
    origem: e.origem,
    createdAt: e.createdAt.toISOString(),
  };
}

export type AnamneseComConsulta = Prisma.AnamneseGetPayload<{
  include: { consulta: { include: { medico: { select: { nome: true } } } } };
}>;

export function anamneseWire(a: AnamneseComConsulta) {
  return {
    id: a.id,
    consultaId: a.consultaId,
    medico: a.consulta.medico.nome,
    especialidade: a.consulta.especialidade,
    etapa: a.etapa,
    status: a.status,
    coleta: JSON.parse(a.coleta || "{}") as Record<string, unknown>,
    documentos: JSON.parse(a.documentos || "[]") as { nome: string; tipo: string; exameImportado: boolean; resumo?: string }[],
    updatedAt: a.updatedAt.toISOString(),
  };
}

export type PerfilPacienteComUser = Prisma.PerfilPacienteGetPayload<{
  include: { user: { select: { nome: true, email: true } } };
}>;

/** M4: idade calculada pela data de nascimento (America/Sao_Paulo); sem data, a idade legada. */
function idadeDoPerfil(p: { idade: number; dataNascimento: Date | null }): number {
  const iso = dataNascimentoParaIso(p.dataNascimento);
  return (iso ? idadeDeNascimento(iso) : null) ?? p.idade;
}

export function perfilPacienteWire(p: PerfilPacienteComUser) {
  return {
    nome: p.user.nome,
    idade: idadeDoPerfil(p),
    /** M4: "YYYY-MM-DD" (dia de calendário) ou null. */
    dataNascimento: dataNascimentoParaIso(p.dataNascimento),
    genero: p.genero,
    cpf: p.cpf,
    email: p.user.email,
    telefone: p.telefone,
    convenio: p.convenio,
    alergias: JSON.parse(p.alergias || "[]") as string[],
    medicamentos: JSON.parse(p.medicamentos || "[]") as string[],
    tipoSanguineo: p.tipoSanguineo,
    // M3: valores legados ("62 kg", "1,68 m") saem no formato canônico (kg/cm).
    peso: pesoCanonico(p.peso),
    altura: alturaCanonica(p.altura),
    profissao: p.profissao || undefined,
    estadoCivil: p.estadoCivil || undefined,
    comorbidades: JSON.parse(p.comorbidades || "[]") as string[],
    foto: p.foto ?? undefined,
  };
}

/**
 * Carrega todo o estado visível para o usuário, conforme o papel.
 * É o payload do bootstrap e também a resposta "fresca" de toda mutação.
 */
export async function carregarDados(usuario: UsuarioSessao) {
  // B2B Clínicas (PR 1): conta CLINICA não acessa dados B2C/clínicos/admin via bootstrap;
  // os dados da própria clínica vêm de /api/clinica/me.
  // Captadores (PR 2): conta CAPTADOR também não acessa dados B2C/clínicos/admin
  // via bootstrap (papel desconhecido cairia no escopo sem filtro de consultas).
  if (usuario.role === "CLINICA" || usuario.role === "CAPTADOR") {
    return {
      usuario: {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        role: usuario.role,
        precisaTrocarSenha: usuario.precisaTrocarSenha,
      },
      pacientePerfil: null,
      medicoes: [],
      exames: [],
      consultas: [],
      anamneses: [],
      documentos: [],
      arquivos: [],
      notificacoes: [],
      medicos: [],
      pacientes: [],
      tickets: [],
      lembretes: [],
      avaliacoes: [],
      consentimentos: [],
      auditLogs: [],
      mensagens: [],
      suporte: { id: null, nome: "Suporte BION" },
    };
  }

  const souAdmin = usuario.role === "ADMIN";
  const souMedico = usuario.role === "MEDICO";
  const souPaciente = usuario.role === "PACIENTE";

  const consultaWhere = souPaciente
    ? whereConsultasDoPaciente(usuario)
    : souMedico
      ? { medicoId: usuario.id }
      : {};

  // Dependências de visibilidade primeiro (evita carregar todos os pacientes).
  const idsPacientes = souMedico ? await idsPacientesDoMedico(usuario.id) : ([] as string[]);

  // Contas demo não aparecem para outras pessoas (nem para o admin): só a
  // própria conta demo se vê, para o fluxo de apresentação continuar possível.
  const esconderDemo = !ehContaDemo(usuario.id);
  const semDemo = esconderDemo ? foraDemo() : {};
  const semDemoMedico = esconderDemo ? { userId: { notIn: IDS_DEMO } } : {};
  const idsPacientesVisiveis = esconderDemo ? idsPacientes.filter((id) => !ehContaDemo(id)) : idsPacientes;
  const whereMedicos: Prisma.PerfilMedicoWhereInput = souAdmin
    ? { ...semDemoMedico }
    : souMedico
      ? { OR: [{ status: "ativo" }, { userId: usuario.id }], ...semDemoMedico }
      : { status: "ativo", ...semDemoMedico };

  const [consultasRaw, medicosRaw, pacientesRaw, anamnesesRaw] = await Promise.all([
    db.consulta.findMany({
      where: consultaWhere,
      include: {
        medico: { select: { nome: true } },
        paciente: { select: { nome: true } },
        remarcacoes: includeReservaVigente(),
        eventos: includeFaltaWire,
        pagamento: includePagamentoReembolsoWire,
      },
      // Admin: as 500 MAIS RECENTES (desc). Com asc, assim que o banco passava
      // de 500 consultas as de hoje e as futuras nunca chegavam ao cliente.
      // Paciente/médico seguem em ordem cronológica.
      orderBy: { dataInicio: souAdmin ? "desc" : "asc" },
      // P2: admin não baixa agenda infinita no bootstrap
      ...(souAdmin ? { take: 500 } : {}),
    }),
    // Diretório de médicos: paciente/médico só veem ativos; admin vê todos.
    // O médico também recebe o PRÓPRIO perfil mesmo "pendente" (cadastro
    // público em análise), para o app dele mostrar o aviso de aprovação.
    db.perfilMedico.findMany({
      where: whereMedicos,
      include: { user: { select: { id: true, nome: true } } },
    }),
    // P2: pacientes só no escopo do papel (admin=todos, médico=vinculados, paciente=[])
    souAdmin
      ? db.user.findMany({
          where: { role: "PACIENTE", ...semDemo },
          include: { perfilPaciente: true },
          orderBy: { createdAt: "desc" },
          take: 500,
        })
      : souMedico && idsPacientesVisiveis.length > 0
        ? db.user.findMany({
            where: { role: "PACIENTE", id: { in: idsPacientesVisiveis } },
            include: { perfilPaciente: true },
            orderBy: { createdAt: "desc" },
          })
        : Promise.resolve([] as UserComPerfilPaciente[]),
    // Privacidade da consulta: admin não recebe triagem/anamnese.
    !adminVeAnamnese(usuario.role)
      ? Promise.resolve([])
      : db.anamnese.findMany({
      where: souPaciente
        ? { usuarioId: usuario.id }
        : souMedico
          ? { consulta: { medicoId: usuario.id, ...CONSULTA_ABRE_HISTORICO } }
          : {},
      include: { consulta: { include: { medico: { select: { nome: true } } } } },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
  ]);

  // Visibilidade de documentos (espelha a lógica original do app)
  const documentoWhere: Record<string, unknown> = souPaciente
    ? whereDocumentosDoPaciente(usuario)
    : souMedico
      ? { OR: [{ medicoId: usuario.id }, { pacienteId: { in: idsPacientes } }] }
      : {};

  // Visibilidade de arquivos — A3/A4: MESMA regra do download
  // (GET /api/arquivos), via helper único. Paciente: enviados por ele OU
  // destinados a ele (Arquivo.pacienteId). Médico: próprios, enviados por
  // paciente vinculado OU destinados a paciente vinculado. Admin: todos.
  const arquivoWhere = whereArquivosVisiveis(usuario);

  const avaliacaoWhere = souPaciente
    ? { pacienteId: usuario.id }
    : souMedico
      ? { medicoId: usuario.id }
      : {};

  // HARDENING (V9): paciente vê SOMENTE consentimentos com o próprio ID —
  // casar por `quem: nome` expunha registros de homônimos. O rótulo por nome
  // permanece apenas para o médico que registrou (baixa sensibilidade;
  // admin vê tudo).
  const consentimentoWhere = souAdmin
    ? {}
    : souPaciente
      ? { pacienteId: usuario.id }
      : { quem: usuario.nome };

  // Todas as coleções independentes em paralelo (bootstrap rápido)
  const [
    documentos,
    arquivos,
    notificacoes,
    avaliacoesRaw,
    tickets,
    lembretes,
    consentimentos,
    auditLogsRaw,
    mensagensRaw,
    suporte,
    perfilPacienteRaw,
    medicoes,
    exames,
  ] = await Promise.all([
    // M8 (auditoria): TODAS as coleções do bootstrap têm teto — sem ele, o
    // endpoint mais chamado do app devolvia o histórico INTEIRO da conta,
    // crescendo sem limite. 200 mais recentes por coleção (mesmo teto de
    // medições/exames abaixo), na ordenação que o cliente já consumia.
    db.documento.findMany({
      where: documentoWhere,
      include: {
        medico: { select: { nome: true, perfilMedico: { select: { crm: true } } } },
        paciente: { select: { nome: true, perfilPaciente: { select: { cpf: true, dataNascimento: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.arquivo.findMany({ where: arquivoWhere, orderBy: { createdAt: "desc" }, take: 200 }),
    db.notificacao.findMany({
      where: {
        // B4: broadcast por papel EXIGE usuarioId: null — sem isso, uma
        // notificação DIRIGIDA a outro paciente com paraRole preenchido
        // vazaria para todos do papel. Alinhado a notificacoes/route.ts.
        OR: [
          { usuarioId: usuario.id },
          { usuarioId: null, paraRole: usuario.role },
          { AND: [{ usuarioId: null }, { paraRole: null }] },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.avaliacao.findMany({
      where: avaliacaoWhere,
      include: {
        // B-6: id para o wire filtrar por identificador (nunca por nome)
        paciente: { select: { id: true, nome: true } },
        medico: { select: { id: true, nome: true, perfilMedico: { select: { especialidade: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.ticket.findMany({
      where: souAdmin ? {} : { usuarioId: usuario.id },
      include: { usuario: { select: { nome: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.lembrete.findMany({
      where: { usuarioId: usuario.id },
      orderBy: { horario: "asc" },
      take: 200,
    }),
    db.consentimento.findMany({
      where: consentimentoWhere,
      include: { paciente: { select: { nome: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    souAdmin
      ? db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 300 })
      : Promise.resolve([] as Awaited<ReturnType<typeof db.auditLog.findMany>>),
    db.mensagem.findMany({
      where: { OR: [{ deId: usuario.id }, { paraId: usuario.id }] },
      include: {
        de: { select: { nome: true } },
        para: { select: { nome: true } },
      },
      // M8: teto como no GET /api/mensagens (M-16) — busca as 200 mais
      // recentes (desc) e o array é revertido p/ cronológico logo abaixo;
      // com asc + take viriam as 200 mais ANTIGAS e as novas sumiriam.
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.user.findFirst({
      where: { role: "ADMIN", status: "ativo" },
      select: { id: true, nome: true },
    }),
    souPaciente
      ? db.perfilPaciente.findUnique({ where: { userId: usuario.id }, include: { user: { select: { nome: true, email: true } } } })
      : Promise.resolve(null),
    souPaciente
      ? db.medicao.findMany({ where: { usuarioId: usuario.id }, orderBy: { criadoEm: "asc" }, take: 200 })
      : Promise.resolve([] as Awaited<ReturnType<typeof db.medicao.findMany>>),
    souPaciente
      ? db.exameLaboratorial.findMany({ where: { usuarioId: usuario.id }, orderBy: { dataColeta: "asc" }, take: 200 })
      : Promise.resolve([] as Awaited<ReturnType<typeof db.exameLaboratorial.findMany>>),
  ]);

  // M8: mensagens vieram em ordem decrescente (teto nas mais recentes);
  // o wire consome em ordem cronológica, como antes.
  mensagensRaw.reverse();

  const auditLogs = auditLogsRaw;

  // V7 — leitura POR USUÁRIO de broadcasts: a linha é compartilhada, o estado
  // "lida" mostrado a este usuário vem das NotificacaoLeitura dele. Para
  // notificações dirigidas (usuarioId preenchido) o "lida" da própria linha
  // continua valendo (privado por construção).
  const idsBroadcast = notificacoes.filter((n) => n.usuarioId === null).map((n) => n.id);
  const leiturasProprias = idsBroadcast.length
    ? await db.notificacaoLeitura.findMany({
        where: { usuarioId: usuario.id, notificacaoId: { in: idsBroadcast } },
        select: { notificacaoId: true },
      })
    : [];
  const lidasPorMim = new Set(leiturasProprias.map((l) => l.notificacaoId));

  const notasMedicos = await notasReais(medicosRaw.map((m) => m.userId));

  // Pacientes já vêm filtrados na query (P2)
  const pacientesVisiveis = pacientesRaw;

  return {
    usuario: {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      role: usuario.role,
      precisaTrocarSenha: usuario.precisaTrocarSenha,
    },
    pacientePerfil: perfilPacienteRaw ? perfilPacienteWire(perfilPacienteRaw) : null,
    medicoes: medicoes.map((m) => ({
      id: m.id,
      tipo: m.tipo,
      valor1: m.valor1,
      valor2: m.valor2 ?? undefined,
      criadoEm: m.criadoEm.toISOString(),
    })),
    exames: exames.map((e) => exameWire(e)),
    // Sessão por CPF: consultas/documentos do cadastro sem conta estão no
    // usuário técnico; para a tela do paciente, o dono é a própria sessão.
    consultas: consultasRaw.map((c) => {
      const w = consultaParaPapel(consultaWire(c), usuario.role);
      return souPaciente && ehSessaoCpf(usuario) && w.pacienteId !== usuario.id ? { ...w, pacienteId: usuario.id } : w;
    }),
    anamneses: anamnesesRaw.map((a) => anamneseWire(a)),
    documentos: documentos.map((doc) => {
      const w = documentoParaPapel(documentoWire(doc), usuario.role);
      return souPaciente && ehSessaoCpf(usuario) && w.pacienteId !== usuario.id ? { ...w, pacienteId: usuario.id } : w;
    }),
    // Decisão do Alisson (09/11): admin vê só "Receita.pdf"/"Exame.jpg"…,
    // nunca o nome original (mascara-admin.ts). Médico/paciente: sem mudança.
    arquivos: arquivos.map((a) => (souAdmin ? arquivoParaAdmin(arquivoWire(a)) : arquivoWire(a))),
    notificacoes: notificacoes.map((n) => ({
      ...n,
      lida: n.usuarioId ? n.lida : lidasPorMim.has(n.id),
    })),
    medicos: medicosRaw.map((m) => medicoWire(m, notasMedicos.get(m.userId))),
    pacientes: pacientesVisiveis.map((p) => pacienteWire(p, { mascarar: souMedico, admin: souAdmin })),
    tickets: tickets.map((t) => ticketWire(t)),
    lembretes,
    avaliacoes: avaliacoesRaw.map((a) => avaliacaoWire(a)),
    consentimentos: consentimentos.map((c) => consentimentoWire(c)),
    // Auditoria antiga guarda títulos/nomes de arquivo no texto: mascarados
    // NA LEITURA para o admin (o banco não muda). Só o admin recebe auditLogs.
    auditLogs: auditLogs.map((l) => auditoriaParaAdmin({
      id: l.id,
      ts: l.createdAt.getTime(),
      acao: l.acao,
      categoria: l.categoria,
      severidade: l.severidade,
      usuario: l.usuarioNome,
      role: l.role.toLowerCase(),
      entidade: l.entidade ?? undefined,
      entidadeId: l.entidadeId ?? undefined,
      detalhes: l.detalhes ?? undefined,
    })),
    mensagens: mensagensRaw.map((m) => ({
      id: m.id,
      deId: m.deId,
      de: m.de.nome,
      paraId: m.paraId,
      para: m.para.nome,
      texto: m.texto,
      lida: m.lida,
      createdAt: m.createdAt.toISOString(),
    })),
    suporte: { id: suporte?.id ?? null, nome: suporte?.nome ?? "Suporte BION" },
  };
}

export type DadosFrescos = Awaited<ReturnType<typeof carregarDados>>;

/* ------------------------------------------------------------------ */
/* Efeitos colaterais enviados pelo cliente (notificações + auditoria) */
/* ------------------------------------------------------------------ */

export type NotifPayload = {
  tipo: string;
  titulo: string;
  texto: string;
  para?: "paciente" | "medico" | "admin";
  usuarioId?: string;
};

export type AuditPayload = {
  acao: string;
  categoria: string;
  severidade?: "info" | "warning" | "critical";
  entidade?: string;
  entidadeId?: string;
  detalhes?: string;
};

/** Formas leves (wire) das entidades devolvidas como delta por mutações. */
export type NotificacaoWire = {
  id: string;
  paraRole?: string | null;
  tipo: string;
  titulo: string;
  texto: string;
  lida: boolean;
  createdAt: string;
};

export type AuditWire = {
  id: string;
  ts: number;
  acao: string;
  categoria: string;
  severidade: string;
  usuario: string;
  role: string;
  entidade?: string;
  entidadeId?: string;
  detalhes?: string;
};

export type EfeitosCriados = { notificacoes: NotificacaoWire[]; audit: AuditWire | null };

/** Cria notificações e log de auditoria enviados pelo cliente, com identidade validada no servidor.
 *  Devolve o que FOI CRIADO nesta chamada: as notificações visíveis ao próprio usuário
 *  (para o delta da resposta) e a linha de auditoria. */
export async function aplicarSideEffects(
  usuario: UsuarioSessao,
  notificacoes?: NotifPayload[],
  audit?: AuditPayload,
): Promise<EfeitosCriados> {
  const criadas: NotificacaoWire[] = [];
  if (notificacoes?.length) {
    for (const n of notificacoes) {
      const row = await db.notificacao.create({
        data: {
          tipo: n.tipo,
          titulo: n.titulo,
          texto: n.texto,
          paraRole: n.para ? n.para.toUpperCase() : null,
          usuarioId: n.usuarioId ?? null,
        },
      });
      // Só entra no delta se o PRÓPRIO usuário enxerga esta notificação
      // (mesma regra do where de carregarDados).
      const visivel =
        row.usuarioId === usuario.id ||
        row.paraRole === usuario.role ||
        (!row.usuarioId && !row.paraRole);
      const wire = {
        id: row.id,
        paraRole: row.paraRole,
        tipo: row.tipo,
        titulo: row.titulo,
        texto: row.texto,
        lida: row.lida,
        createdAt: row.createdAt.toISOString(),
      };
      if (visivel) {
        criadas.push(wire);
      }
      if (row.usuarioId) {
        const destinoId = row.usuarioId;
        after(() =>
          broadcastCanal(
            topicoNotificacoesUsuario(destinoId),
            "nova_notificacao",
            wire as unknown as Record<string, unknown>,
            { privado: true },
          ),
        );
      }
    }
  }
  if (audit) {
    const { registrarAudit } = await import("./auth");
    const row = await registrarAudit(usuario, audit);
    if (row) {
      return {
        notificacoes: criadas,
        // Admin que gerou o evento recebe a mesma máscara do bootstrap.
        audit: (usuario.role === "ADMIN" ? auditoriaParaAdmin : <T,>(l: T) => l)({
          id: row.id,
          ts: row.createdAt.getTime(),
          acao: row.acao,
          categoria: row.categoria,
          severidade: row.severidade,
          usuario: row.usuarioNome,
          role: row.role.toLowerCase(),
          entidade: row.entidade ?? undefined,
          entidadeId: row.entidadeId ?? undefined,
          detalhes: row.detalhes ?? undefined,
        }),
      };
    }
  }
  return { notificacoes: criadas, audit: null };
}
