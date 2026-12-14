"use client";

import { inscricaoAtual, limparSyncPush } from "@/lib/push-cliente";
import { esquecerContaPreferencias } from "@/lib/preferencias-conta";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { EVENTOS_CHAMADA, lerEventoChamada } from "@/lib/chamada-recebida-logica";
import { emitirEventoChamada } from "@/lib/chamada-eventos";
import { statusDeConsultaPaga } from "@/lib/sincronizar-pagamento";

/* ==================================================================== */
/* Tipos públicos, formatação e constantes vazias vivem em bion-tipos.ts */
/* (divisão do monólito — item 8 da auditoria). Reexportados abaixo para */
/* que os imports existentes ("@/lib/bion-store") continuem funcionando. */
/* ==================================================================== */

import {
  ApptStatus,
  AnamneseResumo,
  Arquivo,
  AuditCategoria,
  AuditLog,
  AuditSeveridade,
  Avaliacao,
  Consentimento,
  Consulta,
  Documento,
  ExameLab,
  ItemExame,
  Lembrete,
  Medicao,
  Medico,
  Mensagem,
  Notificacao,
  NotifTipo,
  PacientePerfil,
  PacienteRegistro,
  Sessao,
  TicketSuporte,
  SESSAO_VAZIA,
  PERFIL_VAZIO,
  SUPORTE_VAZIO,
  fmtCurta,
  fmtDataBR,
  fmtHora,
  fmtLonga,
  fmtMensagem,
  fmtQuando,
  fmtTicketData,
  fmtValorBRL,
} from "./bion-tipos";

export type {
  ApptStatus,
  AnamneseResumo,
  Arquivo,
  AuditCategoria,
  AuditLog,
  AuditSeveridade,
  Avaliacao,
  Consentimento,
  Consulta,
  Documento,
  ExameLab,
  ItemExame,
  Lembrete,
  Medicao,
  Medico,
  Mensagem,
  Notificacao,
  NotifTipo,
  PacientePerfil,
  PacienteRegistro,
  Sessao,
  TicketSuporte,
} from "./bion-tipos";
import { normalizarTipoAtendimento } from "./bion-tipos";
import { limparRecusaTermos, mensagemRecusa } from "./aceite-termos";
import { resolverFeito } from "./lembrete-ciclo";
import { normalizarDiasAtendimento, normalizarPausasSemanais } from "./dias-atendimento";

export {
  fmtCurta,
  fmtDataBR,
  fmtHora,
  fmtLonga,
  fmtMensagem,
  fmtQuando,
  fmtTicketData,
  fmtValorBRL,
} from "./bion-tipos";

/* ==================================================================== */
/* Formas vindas da API (wire)                                          */
/* ==================================================================== */

type EstadoFresco = {
  usuario: {
    id: string; nome: string; email: string; role: "PACIENTE" | "MEDICO" | "ADMIN";
    precisaTrocarSenha?: boolean; // V4 — troca obrigatória (contas criadas pelo admin)
  };
  medicoes?: {
    id: string; tipo: string; valor1: number; valor2?: number; criadoEm: string;
  }[];
  exames?: {
    id: string; titulo: string; dataColeta: string;
    itens: { nome: string; valor: number; unidade?: string; refMin?: number; refMax?: number }[];
    arquivoNome?: string; origem: string; createdAt: string;
  }[];
  anamneses?: {
    id: string; consultaId: string; medico: string; especialidade: string;
    etapa: string; status: string; coleta: Record<string, Record<string, unknown>>;
    documentos: { nome: string; tipo: string; exameImportado: boolean; resumo?: string }[];
    updatedAt: string;
  }[];
  pacientePerfil: {
    nome: string; idade: number; genero: string; cpf: string; email: string; telefone: string;
    convenio: string; alergias: string[]; medicamentos: string[]; tipoSanguineo: string;
    peso?: string; altura?: string; profissao?: string; estadoCivil?: string;
    comorbidades?: string[]; foto?: string;
  } | null;
  consultas: {
    id: string; medicoId: string; medico: string; pacienteId: string; paciente: string;
    especialidade: string; dataInicio: string; status: string;
    motivoConsulta?: string; motivoCancelamento?: string; resumoMedico?: string;
    valor: number; pago: boolean; semCobranca?: boolean; remarcada?: boolean;
    remarcacaoPendente?: Consulta["remarcacaoPendente"];
    falta?: boolean;
    reembolsoManual?: Consulta["reembolsoManual"];
    podePedirAte?: string | null;
    motivoReagendamento?: Consulta["motivoReagendamento"];
    retornoSugeridoEm?: string | null;
    tipoAtendimento?: string;
    consultaOrigemId?: string | null;
  }[];
  documentos: {
    id: string; tipo: string; titulo: string; conteudo: string; medico: string; medicoId?: string | null; paciente: string;
    pacienteId?: string | null; // M-9: filtro por identificador (homônimos)
    consultaId?: string | null; // A7: consulta em que o documento foi emitido
    medicamento?: string | null; posologia?: string | null; duracao?: string | null;
    observacoes?: string | null; cid?: string | null; controlado?: boolean; createdAt: string;
    medicoCrm?: string | null; pacienteCpf?: string | null; pacienteNascimento?: string | null;
    codigoVerificacao?: string | null; // item 26: id + HMAC do servidor p/ a via impressa
    status?: "emitido" | "cancelado" | string | null;
    canceladoEm?: string | null;
  }[];
  arquivos: {
    id: string; nome: string; tipo: string; tamanhoKb: number; enviadoPor: string;
    consulta: string; createdAt: string; pacienteId?: string | null;
  }[];
  notificacoes: {
    id: string; paraRole?: string | null; tipo: string; titulo: string; texto: string;
    lida: boolean; createdAt: string;
  }[];
  medicos: {
    id: string; nome: string; crm: string; especialidade: string; subespecialidades: string[];
    valor: number; avaliacao: number; numAvaliacoes: number; formacao: string; experiencia: string;
    idiomas: string[]; bio: string; foto?: string; status: string; horariosDisponiveis: string[];
    horariosPorDia?: Record<string, string[]>;
    diasAtendimento?: number[]; pausasSemanais?: { dia: number; inicio: string; fim: string }[];
  }[];
  pacientes: {
    id: string; nome: string; email: string; telefone: string; cpf: string; idade: number;
    dataNascimento?: string | null;
    anoNascimento?: number | null; piiMascarado?: boolean;
    genero: string; convenio: string; status: string; desde: string;
  }[];
  tickets: {
    id: string; usuario: string; perfil: string; assunto: string; categoria: string; mensagem: string;
    status: string; resposta?: string; respondidoPor?: string; dataResposta?: string; createdAt: string;
  }[];
  lembretes: {
    id: string; titulo: string; horario: string; tipo: string; frequencia: string;
    feito: boolean; medicamento?: string | null;
  }[];
  avaliacoes: {
    id: string; paciente: string; medico: string; especialidade: string; nota: number;
    pacienteId?: string | null; medicoId?: string | null; // B-6: filtro por identificador
    comentario?: string; pontualidade?: number; atencao?: number; clareza?: number; createdAt: string;
  }[];
  consentimentos: {
    id: string; paciente: string; quem: string; perfil: string; finalidade: string;
    documentos: number; aceito: boolean; createdAt: string;
  }[];
  auditLogs: {
    id: string; ts: number; acao: string; categoria: string; severidade: string;
    usuario: string; role: string; entidade?: string; entidadeId?: string; detalhes?: string;
  }[];
  mensagens: {
    id: string; deId: string; de: string; paraId: string; para: string;
    texto: string; lida: boolean; createdAt: string;
  }[];
  suporte: { id: string | null; nome: string };
};

/**
 * Delta de mutação — resposta leve das rotas que devolvem APENAS a entidade
 * afetada (POST /api/consultas, PATCH /api/notificacoes, POST /api/mensagens,
 * lembretes, medições, auditoria e — FASE 2 da auditoria — documentos,
 * arquivos, avaliações, médicos, pacientes, tickets, consentimentos, exames,
 * perfil e anamnese). Qualquer campo ausente é simplesmente ignorado; um
 * payload com `usuario` é tratado como estado fresco completo (contrato
 * antigo, p/ compatibilidade).
 */
type DeltaWire = {
  consulta?: EstadoFresco["consultas"][number];
  anamnese?: NonNullable<EstadoFresco["anamneses"]>[number];
  mensagem?: EstadoFresco["mensagens"][number];
  mensagens?: EstadoFresco["mensagens"]; // recibos de leitura (PATCH /api/mensagens)
  notificacoes?: EstadoFresco["notificacoes"];
  audit?: EstadoFresco["auditLogs"][number];
  consultaCriada?: string;
  /** POST /api/consultas: cartão ligado e consulta ainda não paga → abrir checkout. */
  pagarComCartao?: boolean;
  /** POST /api/consultas: cobrança criada (via "simulado" = nada foi cobrado). */
  pagamento?: { via?: string; status?: string } | null;
  lembrete?: EstadoFresco["lembretes"][number];
  lembreteRemovido?: string;
  medicao?: NonNullable<EstadoFresco["medicoes"]>[number];
  perfilPaciente?: { peso?: string; altura?: string }; // sincronização peso/altura (POST /api/medicoes)
  // FASE 2 (auditoria front-end) — entidades únicas das rotas convertidas:
  documento?: EstadoFresco["documentos"][number];
  arquivo?: EstadoFresco["arquivos"][number];
  avaliacao?: EstadoFresco["avaliacoes"][number];
  medico?: EstadoFresco["medicos"][number];
  paciente?: EstadoFresco["pacientes"][number];
  ticket?: EstadoFresco["tickets"][number];
  consentimento?: EstadoFresco["consentimentos"][number];
  exame?: NonNullable<EstadoFresco["exames"]>[number];
  exameRemovido?: string;
  /** PATCH /api/perfil — perfil COMPLETO do paciente (inclui nome sincronizado na sessão). */
  perfilPacienteCompleto?: NonNullable<EstadoFresco["pacientePerfil"]>;
};

/**
 * Retorno de `adicionarConsulta` (POST /api/consultas). B-05: o servidor
 * pode criar a consulta AGUARDANDO PAGAMENTO (`pagarComCartao: true`, status
 * `em_espera`) — quem chama precisa abrir o checkout antes de dizer
 * "marcada". O tipo anterior (boolean) descartava esse flag.
 */
export type ResultadoConsultaCriada = {
  ok: boolean;
  consultaId?: string;
  pagarComCartao?: boolean;
};

/* ==================================================================== */
/* Mapeadores wire → estado do cliente — FONTE ÚNICA usada por aplicar() */
/* (estado fresco) e por aplicarDelta() (entidade única); garante que os */
/* dois caminhos produzem SEMPRE a mesma forma no estado.                */
/* ==================================================================== */

const mapConsulta = (c: EstadoFresco["consultas"][number]): Consulta => ({
  id: c.id,
  medico: c.medico,
  especialidade: c.especialidade,
  paciente: c.paciente,
  medicoId: c.medicoId,
  pacienteId: c.pacienteId,
  data: fmtCurta(c.dataInicio),
  hora: fmtHora(c.dataInicio),
  status: c.status as Consulta["status"],
  ts: new Date(c.dataInicio).getTime(),
  remarcada: c.remarcada,
  motivoCancelamento: c.motivoCancelamento,
  motivoConsulta: c.motivoConsulta,
  resumoMedico: c.resumoMedico,
  valor: fmtValorBRL(c.valor),
  pago: c.pago,
  semCobranca: c.semCobranca ?? false,
  dataISO: c.dataInicio,
  remarcacaoPendente: c.remarcacaoPendente ?? null,
  falta: c.falta ?? false,
  reembolsoManual: c.reembolsoManual ?? null,
  podePedirAte: c.podePedirAte ?? null,
  motivoReagendamento: c.motivoReagendamento ?? null,
  retornoSugeridoEm: c.retornoSugeridoEm ?? null,
  tipoAtendimento: normalizarTipoAtendimento(c.tipoAtendimento),
  consultaOrigemId: c.consultaOrigemId ?? null,
});

const mapDocumento = (x: EstadoFresco["documentos"][number]): Documento => ({
  id: x.id,
  tipo: x.tipo as Documento["tipo"],
  titulo: x.titulo,
  medico: x.medico,
  medicoId: x.medicoId ?? undefined,
  paciente: x.paciente,
  pacienteId: x.pacienteId ?? undefined, // M-9: filtro por identificador
  consultaId: x.consultaId ?? undefined, // A7: vínculo com a consulta de emissão
  conteudo: x.conteudo,
  data: x.createdAt ? fmtLonga(x.createdAt) : "",
  criadoEm: x.createdAt, // A7: ISO confiável p/ documentos sem consultaId
  medicamento: x.medicamento ?? undefined,
  posologia: x.posologia ?? undefined,
  duracao: x.duracao ?? undefined,
  observacoes: x.observacoes ?? undefined,
  cid: x.cid ?? undefined,
  controlado: x.controlado ?? false,
  medicoCrm: x.medicoCrm ?? undefined, // melhoria nº 6: identificação formal no PDF
  pacienteCpf: x.pacienteCpf ?? undefined,
  pacienteNascimento: x.pacienteNascimento ?? undefined,
  codigoVerificacao: x.codigoVerificacao ?? undefined, // item 26: verificação pública da via
  status: x.status === "cancelado" ? "cancelado" : "emitido",
  canceladoEm: x.canceladoEm ?? undefined,
});

const mapArquivo = (a: EstadoFresco["arquivos"][number]): Arquivo => ({
  id: a.id, nome: a.nome, tipo: a.tipo, tamanhoKb: a.tamanhoKb,
  enviadoPor: a.enviadoPor as Arquivo["enviadoPor"], data: fmtLonga(a.createdAt),
  consulta: a.consulta,
  storagePath: (a as { storagePath?: string | null }).storagePath ?? null,
  pacienteId: a.pacienteId ?? null,
});

const mapNotificacao = (n: EstadoFresco["notificacoes"][number]): Notificacao => ({
  id: n.id,
  para: (n.paraRole?.toLowerCase() || undefined) as Notificacao["para"],
  tipo: n.tipo as Notificacao["tipo"],
  titulo: n.titulo, texto: n.texto,
  hora: fmtTicketData(n.createdAt),
  lida: n.lida,
});

const mapMedico = (m: EstadoFresco["medicos"][number]): Medico => ({
  id: m.id, nome: m.nome, crm: m.crm, especialidade: m.especialidade,
  subespecialidades: m.subespecialidades, valor: m.valor, avaliacao: m.avaliacao,
  numAvaliacoes: m.numAvaliacoes, formacao: m.formacao, experiencia: m.experiencia,
  idiomas: m.idiomas, bio: m.bio, foto: m.foto,
  status: m.status as Medico["status"], horariosDisponiveis: m.horariosDisponiveis,
  horariosPorDia: m.horariosPorDia ?? {},
  // Dias podem vir como texto ("1") de dado antigo: vira número aqui também.
  diasAtendimento: normalizarDiasAtendimento(m.diasAtendimento ?? []),
  pausasSemanais: normalizarPausasSemanais(m.pausasSemanais ?? []),
});

const mapPaciente = (p: EstadoFresco["pacientes"][number]): PacienteRegistro => ({
  id: p.id, nome: p.nome, email: p.email, telefone: p.telefone, cpf: p.cpf,
  idade: p.idade, dataNascimento: p.dataNascimento ?? null, genero: p.genero, convenio: p.convenio,
  status: p.status as PacienteRegistro["status"], desde: fmtDataBR(p.desde),
  ...(p.piiMascarado ? { piiMascarado: true, anoNascimento: p.anoNascimento ?? null } : {}),
});

const mapTicket = (t: EstadoFresco["tickets"][number]): TicketSuporte => ({
  id: t.id, usuario: t.usuario, perfil: t.perfil as TicketSuporte["perfil"],
  assunto: t.assunto, categoria: t.categoria as TicketSuporte["categoria"],
  mensagem: t.mensagem, status: t.status as TicketSuporte["status"],
  data: fmtTicketData(t.createdAt), resposta: t.resposta,
  respondidoPor: t.respondidoPor, dataResposta: t.dataResposta ? fmtTicketData(t.dataResposta) : undefined,
});

const mapLembrete = (l: EstadoFresco["lembretes"][number]): Lembrete => ({
  id: l.id, titulo: l.titulo, horario: l.horario,
  tipo: l.tipo as Lembrete["tipo"], frequencia: l.frequencia, feito: l.feito,
  // F7: feitoEm só vem no wire depois da migração 20261104a — leitura
  // estrutural para a árvore funcionar antes e depois dela.
  feitoEm: (l as { feitoEm?: string | null }).feitoEm ?? undefined,
  medicamento: l.medicamento ?? undefined,
});

const mapAvaliacao = (a: EstadoFresco["avaliacoes"][number]): Avaliacao => ({
  id: a.id, paciente: a.paciente, medico: a.medico, especialidade: a.especialidade,
  pacienteId: a.pacienteId ?? undefined, medicoId: a.medicoId ?? undefined, // B-6
  nota: a.nota, comentario: a.comentario, pontualidade: a.pontualidade,
  atencao: a.atencao, clareza: a.clareza, quando: fmtQuando(a.createdAt),
  ts: new Date(a.createdAt).getTime(),
});

const mapConsentimento = (c: EstadoFresco["consentimentos"][number]): Consentimento => ({
  id: c.id, paciente: c.paciente, quem: c.quem,
  perfil: c.perfil as Sessao["role"], finalidade: c.finalidade,
  documentos: c.documentos, quando: fmtQuando(c.createdAt), aceito: c.aceito,
});

const mapAudit = (l: EstadoFresco["auditLogs"][number]): AuditLog => ({
  id: l.id, ts: l.ts, acao: l.acao,
  categoria: l.categoria as AuditLog["categoria"],
  severidade: l.severidade as AuditLog["severidade"],
  usuario: l.usuario, role: l.role as Sessao["role"],
  entidade: l.entidade, entidadeId: l.entidadeId, detalhes: l.detalhes,
});

const mapMedicao = (m: NonNullable<EstadoFresco["medicoes"]>[number]): Medicao => ({
  id: m.id,
  tipo: m.tipo as Medicao["tipo"],
  valor1: m.valor1,
  valor2: m.valor2,
  criadoEm: m.criadoEm,
  quando: fmtCurta(m.criadoEm),
});

const mapExame = (e: NonNullable<EstadoFresco["exames"]>[number]): ExameLab => ({
  id: e.id,
  titulo: e.titulo,
  dataColeta: e.dataColeta,
  itens: e.itens,
  arquivoNome: e.arquivoNome,
  origem: e.origem as ExameLab["origem"],
  quando: fmtCurta(e.dataColeta),
});

const mapAnamnese = (a: NonNullable<EstadoFresco["anamneses"]>[number]): AnamneseResumo => ({
  id: a.id,
  consultaId: a.consultaId,
  medico: a.medico,
  especialidade: a.especialidade,
  etapa: a.etapa,
  status: a.status as AnamneseResumo["status"],
  coleta: a.coleta,
  documentos: a.documentos,
  atualizadaEm: fmtTicketData(a.updatedAt),
  ts: new Date(a.updatedAt).getTime(),
});

/* ==================================================================== */
/* Infra do store                                                       */
/* ==================================================================== */

/**
 * Assina um canal Realtime PRIVADO do próprio usuário (mensagens ou
 * notificações). O tópico (com sufixo HMAC) vem do servidor em
 * GET /api/realtime/canais; o acesso é validado pela policy RLS de
 * realtime.messages (migração 20261013a_canais_usuario_privados.sql).
 * Mesmo modelo da sala (teleconsulta-chamada.ts): setAuth + private: true,
 * renovando o token a cada 10 min. Falhou? Segue só com o polling.
 */
async function assinarCanalPrivadoUsuario(
  tipo: "mensagens" | "notificacoes",
  montar: (ch: import("@supabase/supabase-js").RealtimeChannel) => import("@supabase/supabase-js").RealtimeChannel,
): Promise<(() => void) | undefined> {
  const res = await fetch("/api/realtime/canais", { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) return undefined;
  const topicos = (await res.json()) as { mensagens?: string; notificacoes?: string };
  const topico = topicos[tipo];
  if (!topico) return undefined;
  const { createSupabaseBrowserClient } = await import("@/lib/supabase/browser");
  const sb = createSupabaseBrowserClient();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    console.warn(`[Realtime] ${tipo}: sem sessão do Supabase Auth, seguindo só com polling`);
    return undefined;
  }
  await sb.realtime.setAuth(token);
  const canal = montar(sb.channel(topico, { config: { private: true } })).subscribe();
  const timer = setInterval(async () => {
    try {
      const { data: d } = await sb.auth.getSession();
      if (d.session?.access_token) await sb.realtime.setAuth(d.session.access_token);
    } catch {
      /* próximo ciclo tenta de novo */
    }
  }, 10 * 60_000);
  return () => {
    clearInterval(timer);
    void sb.removeChannel(canal);
  };
}

/**
 * Chamada recebida (tele v2, fase 2): os eventos do toque chegam no MESMO
 * canal privado de notificações e vão para a tela ChamadaRecebida pela ponte
 * chamada-eventos.ts. Admin não recebe toque (nem ouve os eventos).
 */
function ouvirChamadaRecebida(
  ch: import("@supabase/supabase-js").RealtimeChannel,
  role: Sessao["role"],
): import("@supabase/supabase-js").RealtimeChannel {
  if (role !== "paciente" && role !== "medico") return ch;
  for (const nome of EVENTOS_CHAMADA) {
    ch.on("broadcast", { event: nome }, ({ payload }) => {
      const ev = lerEventoChamada(nome, payload);
      if (ev) emitirEventoChamada(ev);
    });
  }
  return ch;
}

async function api<T>(url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...init,
    });
    const json = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) {
      const msg = mensagemRecusa(json as { erro?: unknown; codigo?: unknown } | null, "Não foi possível concluir a operação.");
      toast.error(msg);
      return null;
    }
    return json as T;
  } catch {
    toast.error("Falha de conexão com o servidor.");
    return null;
  }
}

type RespostaAuth = {
  ok: boolean;
  role?: Sessao["role"];
  /** Cadastro criado, ou login com senha certa e e-mail ainda não confirmado. */
  precisaConfirmarEmail?: boolean;
  mensagem?: string;
  erro?: string;
};

type RespostaSenha = { ok: boolean; erro?: string };

/** Resposta do cadastro completo (paciente, médico ou fim do cadastro com Google). */
export type RespostaCadastro = RespostaAuth & { erro?: string; campo?: string };
export type RotaCadastro = "/api/auth/registro" | "/api/auth/registro-medico" | "/api/auth/completar-cadastro";

type Store = {
  sessao: Sessao;
  autenticado: boolean;
  carregando: boolean;
  /** B24: a carga inicial FALHOU (sessão/bootstrap) — distinto de "não
   *  autenticado": os layouts mostram erro com "tentar novamente" em vez
   *  de redirecionar para o login como se fosse logout. */
  erroCarga: boolean;
  tentarNovamenteCarga: () => void;
  /** V4 — conta criada pela administração: troca de senha obrigatória. */
  precisaTrocarSenha: boolean;
  trocarSenha: (senhaAtual: string, novaSenha: string) => Promise<RespostaSenha>;
  entrar: (email: string, senha: string) => Promise<RespostaAuth>;
  /** Cadastro completo: devolve erro e campo do servidor (sem toast) para a tela marcar o campo. */
  cadastrar: (rota: RotaCadastro, corpo: Record<string, unknown>) => Promise<RespostaCadastro>;
  sair: () => Promise<void>;
  medicoes: Medicao[];
  exames: ExameLab[];
  anamneses: AnamneseResumo[];
  registrarMedicao: (tipo: "peso" | "altura" | "pa", valor1: number, valor2?: number) => Promise<boolean>;
  aplicarEstadoFresco: (d: unknown) => boolean;
  /** Aplica delta de mutação (entidade única) vindo do servidor; compatível com estado fresco completo. */
  aplicarDelta: (d: unknown) => boolean;
  excluirExame: (id: string) => void;
  documentosVisiveis: Documento[];
  consultas: Consulta[];
  arquivos: Arquivo[];
  notificacoes: Notificacao[];
  documentos: Documento[];
  medicos: Medico[];
  tickets: TicketSuporte[];
  lembretes: Lembrete[];
  pacientePerfil: PacientePerfil;
  naoLidas: number;
  notificacoesVisiveis: Notificacao[];
  mensagens: Mensagem[];
  suporte: { id: string | null; nome: string };
  naoLidasMensagens: number;
  /** Resolve `true` só quando o servidor aceitou (erros já viram toast em `api`). */
  enviarMensagem: (paraId: string, texto: string) => Promise<boolean>;
  marcarConversaLida: (comUsuarioId: string) => void;
  emitirDocumento: (d: Omit<Documento, "id" | "data"> & { consultaId?: string }, pacienteIdExplicito?: string) => void;
  /** Resolvem `true` só quando o servidor aceitou (erros já viram toast em `api`). */
  cancelarConsulta: (id: string, motivo: string) => Promise<boolean>;
  remarcarConsulta: (id: string, data: string, hora: string) => Promise<boolean>;
  concluirConsulta: (id: string, resumo?: string) => void;
  /** Resolve `ok: false` em erro (o toast já foi mostrado). Com `pagarComCartao`
   *  a consulta nasceu aguardando pagamento: abra o checkout antes de dizer
   *  que está marcada. */
  adicionarConsulta: (c: Omit<Consulta, "id" | "status" | "ts"> & { status?: "pendente_anamnese" }, vinculo?: { tipoAtendimento: "retorno"; consultaOrigemId: string }) => Promise<ResultadoConsultaCriada>;
  concluirAnamnese: (consultaId: string) => Promise<boolean>;
  pularAnamnese: (consultaId: string) => Promise<boolean>;
  registrarDocAnamnese: (consultaId: string, doc: { nome: string; tipo: string; exameImportado: boolean; resumo?: string }) => void;
  /**
   * A3: médico deve informar o destinatário — `pacienteId` e/ou `consultaId`
   * (o servidor deriva/valida). Sem nenhum, o arquivo fica sem destinatário
   * (visível só a quem enviou e ao admin). Paciente: ignorado (sempre ele).
   */
  adicionarArquivo: (a: Omit<Arquivo, "id" | "data"> & { file?: File; consultaId?: string }) => void;
  marcarLida: (id: string) => void;
  marcarTodasLidas: () => void;
  avaliacoes: Avaliacao[];
  avaliarConsulta: (a: Omit<Avaliacao, "id" | "quando" | "ts">, medicoIdExplicito?: string) => void;
  consentimentos: Consentimento[];
  consentimentosVisiveis: Consentimento[];
  /** Resolve `true` só quando o servidor registrou o consentimento (LGPD — o PDF do prontuário aguarda esta confirmação). */
  registrarConsentimento: (
    c: Omit<Consentimento, "id" | "quando" | "quem" | "perfil">,
  ) => Promise<boolean>;
  /** Resolvem `true` só quando o servidor aceitou (erros já viram toast em `api`). */
  adicionarTicket: (t: Omit<TicketSuporte, "id" | "data" | "status">) => Promise<boolean>;
  responderTicket: (id: string, resposta: string) => Promise<boolean>;
  adicionarLembrete: (l: Omit<Lembrete, "id" | "feito">) => Promise<boolean>;
  alternarLembrete: (id: string) => void;
  removerLembrete: (id: string) => void;
  /** A2: resolve `true` só quando o servidor confirmou (erros já viram toast em `api`). */
  atualizarPacientePerfil: (p: Partial<PacientePerfil>) => Promise<boolean>;
  atualizarMedico: (id: string, dados: Partial<Medico>) => void;
  aprovarMedico: (id: string) => void;
  suspenderMedico: (id: string) => void;
  auditLogs: AuditLog[];
  registrarAudit: (log: Omit<AuditLog, "id" | "ts" | "usuario" | "role">) => void;
  /** LGPD — irreversível: SEMPRE por id (nunca por nome). true = servidor confirmou. */
  anonimizarPaciente: (pacienteId: string) => Promise<boolean>;
  excluirDadosPaciente: (pacienteId: string) => Promise<boolean>;
  pacientes: PacienteRegistro[];
  /** Resolve true quando a conta foi criada; false em erro (o toast já foi mostrado). */
  adicionarPaciente: (p: Omit<PacienteRegistro, "id" | "desde">) => Promise<boolean>;
  atualizarPaciente: (id: string, dados: Partial<PacienteRegistro>) => void;
  excluirPaciente: (id: string) => void;
  adicionarMedico: (m: Omit<Medico, "id" | "avaliacao" | "numAvaliacoes">) => void;
  excluirMedico: (id: string) => void;
  atualizarConsulta: (id: string, dados: Partial<Consulta>) => void;
  /**
   * O servidor já disse que esta consulta está paga (leitura).
   * Só atualiza a tela. Não chama a API e não grava `pago`.
   */
  refletirPagamentoConsulta: (id: string, status: string) => void;
};

const BionContext = createContext<Store | null>(null);

/* ==================================================================== */
/* Provider — dados vivem no banco (via API), não mais no localStorage  */
/* ==================================================================== */

export function BionProvider({ children }: { children: ReactNode }) {
  const [consultas, setConsultas] = useState<Consulta[]>([]);
  const [arquivos, setArquivos] = useState<Arquivo[]>([]);
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [medicos, setMedicos] = useState<Medico[]>([]);
  const [pacientes, setPacientes] = useState<PacienteRegistro[]>([]);
  const [tickets, setTickets] = useState<TicketSuporte[]>([]);
  const [lembretes, setLembretes] = useState<Lembrete[]>([]);
  const [pacientePerfil, setPacientePerfil] = useState<PacientePerfil>(PERFIL_VAZIO);
  const [sessao, setSessaoState] = useState<Sessao>(SESSAO_VAZIA);
  const [consentimentos, setConsentimentos] = useState<Consentimento[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>([]);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [medicoes, setMedicoes] = useState<Medicao[]>([]);
  const [exames, setExames] = useState<ExameLab[]>([]);
  const [anamneses, setAnamneses] = useState<AnamneseResumo[]>([]);
  const [suporte, setSuporte] = useState<{ id: string | null; nome: string }>(SUPORTE_VAZIO);
  const [autenticado, setAutenticado] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState(false);
  const [precisaTrocarSenha, setPrecisaTrocarSenha] = useState(false);

  const sessaoRef = useRef(sessao);
  const consultasRef = useRef(consultas);
  const medicosRef = useRef(medicos);
  const pacientesRef = useRef(pacientes);
  const lembretesRef = useRef(lembretes);
  /** Polling incremental: createdAt da mensagem mais recente já conhecida. */
  const ultimaMsgTsRef = useRef<string | null>(null);
  /** Single-flight do bootstrap (evita duas cargas completas em montagens rápidas). */
  const bootstrapEmAndamentoRef = useRef(false);

  useEffect(() => {
    sessaoRef.current = sessao;
  }, [sessao]);
  useEffect(() => {
    consultasRef.current = consultas;
  }, [consultas]);
  useEffect(() => {
    medicosRef.current = medicos;
  }, [medicos]);
  useEffect(() => {
    pacientesRef.current = pacientes;
  }, [pacientes]);
  useEffect(() => {
    lembretesRef.current = lembretes;
  }, [lembretes]);

  /** Aplica o estado fresco vindo do servidor */
  const aplicar = useCallback((d: EstadoFresco | null) => {
    if (!d) return;
    setSessaoState({
      id: d.usuario.id,
      role: d.usuario.role.toLowerCase() as Sessao["role"],
      nome: d.usuario.nome,
      email: d.usuario.email,
    });
    setPrecisaTrocarSenha(!!d.usuario.precisaTrocarSenha);
    setConsultas(d.consultas.map(mapConsulta));
    setDocumentos(d.documentos.map(mapDocumento));
    setArquivos(d.arquivos.map(mapArquivo));
    setNotificacoes(d.notificacoes.map(mapNotificacao));
    setMedicos(d.medicos.map(mapMedico));
    setPacientes(d.pacientes.map(mapPaciente));
    setTickets(d.tickets.map(mapTicket));
    setLembretes(d.lembretes.map(mapLembrete));
    setAvaliacoes(d.avaliacoes.map(mapAvaliacao));
    setConsentimentos(d.consentimentos.map(mapConsentimento));
    setAuditLogs(d.auditLogs.map(mapAudit));
    setMensagens(d.mensagens.map((m) => ({ ...fmtMensagem(m), minha: m.deId === d.usuario.id })));
    // Polling incremental: guarda o instante da mensagem mais recente
    const tsMaximo = d.mensagens.reduce((acc, m) => (m.createdAt > acc ? m.createdAt : acc), "");
    ultimaMsgTsRef.current = tsMaximo || null;
    if (d.medicoes) setMedicoes(d.medicoes.map(mapMedicao));
    if (d.exames) setExames(d.exames.map(mapExame));
    if (d.anamneses) setAnamneses(d.anamneses.map(mapAnamnese));
    if (d.suporte.id) setSuporte(d.suporte);
    if (d.pacientePerfil) setPacientePerfil(d.pacientePerfil);
  }, []);

  /** Carrega sessão + bootstrap ao montar (single-flight: montagens rápidas
   *  ou re-montagens do provider não disparam duas cargas completas).
   *  B24: falha de rede/servidor (api → null) NÃO é "não autenticado" —
   *  /api/auth/sessao responde 200 { autenticado: false } para quem não
   *  tem sessão. Falha vira `erroCarga`, com retry por tentarNovamenteCarga. */
  const carregarInicial = useCallback(async () => {
    if (bootstrapEmAndamentoRef.current) return;
    bootstrapEmAndamentoRef.current = true;
    setCarregando(true);
    setErroCarga(false);
    try {
      const s = await api<{ autenticado: boolean; usuario?: { id: string; nome: string; email: string; role: string; precisaTrocarSenha?: boolean } }>(
        "/api/auth/sessao",
      );
      if (!s) {
        setErroCarga(true);
        return;
      }
      if (s.autenticado && s.usuario?.precisaTrocarSenha) {
        // Auditoria admin (C2): com troca de senha pendente o servidor recusa
        // o bootstrap (403). Abre direto a tela de troca; os dados são
        // carregados em trocarSenha() após o sucesso.
        setSessaoState({
          id: s.usuario.id,
          role: s.usuario.role.toLowerCase() as Sessao["role"],
          nome: s.usuario.nome,
          email: s.usuario.email,
        });
        setPrecisaTrocarSenha(true);
        setAutenticado(true);
      } else if (s.autenticado && s.usuario) {
        const dados = await api<EstadoFresco>("/api/bootstrap");
        if (dados) {
          aplicar(dados);
          setAutenticado(true);
        } else {
          // Sessão válida, bootstrap falhou: erro de carga, não logout.
          setErroCarga(true);
        }
      } else if (s.autenticado) {
        // Resposta incoerente (autenticado sem usuário): trata como falha.
        setErroCarga(true);
      }
      // s.autenticado === false: não autenticado de verdade — sem erro.
    } finally {
      setCarregando(false);
      bootstrapEmAndamentoRef.current = false;
    }
  }, [aplicar]);

  useEffect(() => {
    void carregarInicial();
  }, [carregarInicial]);

  const tentarNovamenteCarga = useCallback(() => {
    void carregarInicial();
  }, [carregarInicial]);

  /** Mescla mensagens no estado (novas por id, atualizações de recibo de
   *  leitura) e avança o marcador do polling incremental. */
  const mesclarMensagens = useCallback((rows: Parameters<typeof fmtMensagem>[0][]) => {
    if (!rows.length) return;
    setMensagens((prev) => {
      const mapa = new Map(prev.map((m) => [m.id, m]));
      for (const m of rows) {
        mapa.set(m.id, { ...fmtMensagem(m), minha: m.deId === sessaoRef.current.id });
      }
      const arr = Array.from(mapa.values());
      arr.sort((a, b) => a.ts - b.ts);
      return arr;
    });
    const tsMaximo = rows.reduce((acc, m) => (m.createdAt > acc ? m.createdAt : acc), "");
    if (tsMaximo) {
      const atual = ultimaMsgTsRef.current;
      ultimaMsgTsRef.current = !atual || tsMaximo > atual ? tsMaximo : atual;
    }
  }, []);

  /** Polling de mensagens — INCREMENTAL: com ?desde= o servidor devolve apenas
   *  mensagens novas ou com recibo de leitura atualizado (payload mínimo a
   *  cada 4s em vez de recarregar a conversa inteira). Sem toast em falha. */
  const buscarMensagens = useCallback(async () => {
    try {
      const desde = ultimaMsgTsRef.current;
      const url = desde
        ? `/api/mensagens?desde=${encodeURIComponent(desde)}`
        : "/api/mensagens";
      const res = await fetch(url, { headers: { "Content-Type": "application/json" } });
      if (!res.ok) return;
      const json = (await res.json()) as { mensagens?: Parameters<typeof fmtMensagem>[0][] } | null;
      if (json?.mensagens) {
        if (desde) {
          mesclarMensagens(json.mensagens);
        } else {
          // primeira varredura sem marcador — substitui (comportamento original)
          setMensagens(
            json.mensagens.map((m) => ({
              ...fmtMensagem(m),
              minha: m.deId === sessaoRef.current.id,
            })),
          );
        }
      }
    } catch {
      // polling silencioso: rede instável não deve alarmar o usuário
    }
  }, [mesclarMensagens]);

  /** FASE 3 (auditoria front) — tempo real via SSE. Enquanto o stream está
   *  aberto, o polling de segurança abaixo NÃO dispara (tráfego ocioso cai de
   *  ~15 req/min p/ ~1 reconexão/min). EventSource same-origin envia o cookie
   *  de sessão; 401/queda → readyState sai de OPEN e o polling assume sozinho.
   *  `open`/reconexão dispara uma varredura incremental imediata para fechar a
   *  janela perdida durante a desconexão. */
  const streamRef = useRef<EventSource | null>(null);

  useEffect(() => {
    // Com troca de senha pendente o servidor responde 403 (auditoria C2).
    if (!autenticado || precisaTrocarSenha || typeof EventSource === "undefined") return;
    const es = new EventSource("/api/mensagens/stream");
    streamRef.current = es;
    const aoMensagens = (ev: MessageEvent<string>) => {
      try {
        const dados = JSON.parse(ev.data) as {
          mensagens?: Parameters<typeof mesclarMensagens>[0];
        } | null;
        if (dados?.mensagens?.length) mesclarMensagens(dados.mensagens);
      } catch {
        // payload inválido: ignora — polling de segurança cobre
      }
    };
    es.addEventListener("mensagens", aoMensagens as EventListener);
    const aoAbrir = () => void buscarMensagens();
    es.addEventListener("open", aoAbrir);
    return () => {
      es.close();
      streamRef.current = null;
    };
  }, [autenticado, precisaTrocarSenha, mesclarMensagens, buscarMensagens]);

  /** Rede de segurança do stream: só consulta quando o SSE NÃO está aberto
   *  (navegador sem EventSource, 401 pós-revogação, rede instável). */
  useEffect(() => {
    if (!autenticado || precisaTrocarSenha) return;
    const id = setInterval(() => {
      if (streamRef.current?.readyState !== 1) void buscarMensagens();
    }, 4000);
    return () => clearInterval(id);
  }, [autenticado, precisaTrocarSenha, buscarMensagens]);

  const entrar = useCallback(
    async (email: string, senha: string): Promise<RespostaAuth> => {
      // Não passa por api(): o 403 de e-mail não confirmado precisa chegar
      // inteiro na tela. api() descarta o corpo e mostra um toast genérico.
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, senha }),
        });
        const json = (await res.json().catch(() => null)) as
          | (EstadoFresco & { erro?: unknown; precisaConfirmarEmail?: boolean })
          | null;
        if (json && json.precisaConfirmarEmail) {
          const texto =
            typeof json.erro === "string"
              ? json.erro
              : "Confirme seu e-mail para entrar. Abra o link que enviamos no cadastro.";
          return { ok: false, precisaConfirmarEmail: true, mensagem: texto, erro: texto };
        }
        if (!res.ok || !json || !json.usuario) {
          return {
            ok: false,
            erro:
              typeof json?.erro === "string"
                ? json.erro
                : res.status === 429
                  ? "Muitas tentativas. Aguarde alguns minutos e tente de novo."
                  : "Não foi possível entrar. Verifique e-mail e senha.",
          };
        }
        aplicar(json);
        setErroCarga(false);
        setAutenticado(true);
        return { ok: true, role: json.usuario.role.toLowerCase() as Sessao["role"] };
      } catch {
        return { ok: false, erro: "Falha de conexão com o servidor." };
      }
    },
    [aplicar],
  );

  const cadastrar = useCallback(
    async (rota: RotaCadastro, corpo: Record<string, unknown>): Promise<RespostaCadastro> => {
      try {
        const res = await fetch(rota, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(corpo),
        });
        const json = (await res.json().catch(() => null)) as
          | (EstadoFresco & { erro?: unknown; campo?: unknown; precisaConfirmarEmail?: boolean })
          | null;
        if (json && json.precisaConfirmarEmail) {
          return {
            ok: false,
            precisaConfirmarEmail: true,
            mensagem: "Conta criada! Enviamos um link para o seu e-mail: confirme para entrar.",
          };
        }
        if (!res.ok || !json || !json.usuario) {
          return {
            ok: false,
            erro:
              typeof json?.erro === "string"
                ? json.erro
                : res.status === 429
                  ? "Muitas tentativas. Aguarde alguns minutos e tente de novo."
                  : "Não foi possível concluir o cadastro. Tente novamente.",
            campo: typeof json?.campo === "string" ? json.campo : undefined,
          };
        }
        aplicar(json);
        setErroCarga(false);
        setAutenticado(true);
        return { ok: true, role: json.usuario.role.toLowerCase() as Sessao["role"] };
      } catch {
        return { ok: false, erro: "Falha de conexão com o servidor." };
      }
    },
    [aplicar],
  );

  const sair = useCallback(async () => {
    // A recusa dos termos ("Agora não") não passa para a próxima conta/sessão.
    limparRecusaTermos();
    // Push: manda o endpoint DESTE aparelho ao logout (servidor apaga a inscrição) e só depois desinscreve local.
    const inscricao = await inscricaoAtual();
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(inscricao ? { endpoint: inscricao.endpoint } : {}),
      });
    } catch {
      // mesmo sem rede, encerra a sessão local
    }
    await inscricao?.unsubscribe().catch(() => false);
    limparSyncPush();
    esquecerContaPreferencias();
    setErroCarga(false);
    setAutenticado(false);
    setPrecisaTrocarSenha(false);
    setSessaoState(SESSAO_VAZIA);
    setConsultas([]);
    setArquivos([]);
    setNotificacoes([]);
    setDocumentos([]);
    setPacientes([]);
    setTickets([]);
    setLembretes([]);
    setConsentimentos([]);
    setAuditLogs([]);
    setAvaliacoes([]);
    setMensagens([]);
    setMedicoes([]);
    setExames([]);
    setAnamneses([]);
    setSuporte(SUPORTE_VAZIO);
    setPacientePerfil(PERFIL_VAZIO);
    ultimaMsgTsRef.current = null;
  }, []);

  /** V4 — troca de senha autenticada (contas criadas pela administração
   *  nascem com senha padrão; o app bloqueia até a troca). Ao concluir,
   *  o flag local cai e o app é liberado sem novo login. */
  const trocarSenha = useCallback(
    async (senhaAtual: string, novaSenha: string): Promise<RespostaSenha> => {
      try {
        const res = await fetch("/api/auth/senha", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ senhaAtual, novaSenha }),
        });
        const json = (await res.json().catch(() => null)) as { erro?: string } | null;
        if (!res.ok) {
          return { ok: false, erro: json?.erro ?? "Não foi possível alterar a senha." };
        }
        setPrecisaTrocarSenha(false);
        // Liberado pelo servidor: carrega o estado que ficou bloqueado (403)
        // enquanto a troca estava pendente.
        const dados = await api<EstadoFresco>("/api/bootstrap");
        if (dados) aplicar(dados);
        return { ok: true };
      } catch {
        return { ok: false, erro: "Falha de conexão com o servidor." };
      }
    },
    [aplicar],
  );

  /** Aplica um estado fresco externo (ex.: resposta do upload de laudo pela IA). */
  const aplicarEstadoFresco = useCallback(
    (d: unknown) => {
      if (!d || typeof d !== "object" || !("usuario" in (d as Record<string, unknown>))) return false;
      aplicar(d as EstadoFresco);
      return true;
    },
    [aplicar],
  );

  /**
   * Aplica um DELTA vindo do servidor (entidade única criada/atualizada).
   * Compatível com o contrato antigo: se o payload traz `usuario`, é estado
   * fresco completo e segue pelo caminho de sempre (`aplicar`).
   */
  const aplicarDelta = useCallback(
    (d: unknown): boolean => {
      if (!d || typeof d !== "object") return false;
      if ("usuario" in d) {
        return aplicarEstadoFresco(d);
      }
      const delta = d as DeltaWire;
      if (delta.consulta) {
        const mapeada = mapConsulta(delta.consulta);
        setConsultas((prev) =>
          prev.some((x) => x.id === mapeada.id)
            ? prev.map((x) => (x.id === mapeada.id ? mapeada : x))
            : [...prev, mapeada],
        );
      }
      if (delta.anamnese) {
        const mapeada = mapAnamnese(delta.anamnese);
        setAnamneses((prev) =>
          prev.some((x) => x.id === mapeada.id)
            ? prev.map((x) => (x.id === mapeada.id ? mapeada : x))
            : [mapeada, ...prev],
        );
      }
      if (delta.mensagem) {
        const m = {
          ...fmtMensagem(delta.mensagem),
          minha: delta.mensagem.deId === sessaoRef.current.id,
        };
        setMensagens((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        // mantém o marcador do polling incremental adiantado
        if (!ultimaMsgTsRef.current || delta.mensagem.createdAt > ultimaMsgTsRef.current) {
          ultimaMsgTsRef.current = delta.mensagem.createdAt;
        }
      }
      // Recibos de leitura (PATCH /api/mensagens) — atualiza "lida" por id
      if (delta.mensagens?.length) {
        const atualizadas = new Map(
          delta.mensagens.map((m) => [m.id, { ...fmtMensagem(m), minha: m.deId === sessaoRef.current.id }]),
        );
        setMensagens((prev) => prev.map((m) => atualizadas.get(m.id) ?? m));
      }
      // Lembretes (contrato delta — POST/PATCH/DELETE /api/lembretes)
      if (delta.lembrete) {
        const l = delta.lembrete;
        const mapeado: Lembrete = {
          id: l.id,
          titulo: l.titulo,
          horario: l.horario,
          tipo: l.tipo as Lembrete["tipo"],
          frequencia: l.frequencia,
          feito: l.feito,
          medicamento: l.medicamento ?? undefined,
        };
        setLembretes((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [...prev, mapeado],
        );
      }
      if (delta.lembreteRemovido) {
        const id = delta.lembreteRemovido;
        setLembretes((prev) => prev.filter((x) => x.id !== id));
      }
      // FASE 2 (auditoria front-end) — entidades únicas das rotas convertidas.
      // Coleções ordenadas por createdAt desc (documentos, arquivos, avaliações,
      // tickets, consentimentos) recebem a entidade NO TOPO; substituição em
      // posição quando o id já existe (atualização sem reordenar).
      if (delta.documento) {
        const mapeado = mapDocumento(delta.documento);
        setDocumentos((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [mapeado, ...prev],
        );
      }
      if (delta.arquivo) {
        const mapeado = mapArquivo(delta.arquivo);
        setArquivos((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [mapeado, ...prev],
        );
      }
      if (delta.avaliacao) {
        const mapeado = mapAvaliacao(delta.avaliacao);
        setAvaliacoes((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [mapeado, ...prev],
        );
      }
      if (delta.medico) {
        const mapeado = mapMedico(delta.medico);
        setMedicos((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [...prev, mapeado],
        );
      }
      if (delta.paciente) {
        const mapeado = mapPaciente(delta.paciente);
        setPacientes((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [...prev, mapeado],
        );
      }
      if (delta.ticket) {
        const mapeado = mapTicket(delta.ticket);
        setTickets((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [mapeado, ...prev],
        );
      }
      if (delta.consentimento) {
        const mapeado = mapConsentimento(delta.consentimento);
        setConsentimentos((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [mapeado, ...prev],
        );
      }
      if (delta.exame) {
        const mapeado = mapExame(delta.exame);
        setExames((prev) =>
          prev.some((x) => x.id === mapeado.id)
            ? prev.map((x) => (x.id === mapeado.id ? mapeado : x))
            : [...prev, mapeado],
        );
      }
      if (delta.exameRemovido) {
        const id = delta.exameRemovido;
        setExames((prev) => prev.filter((x) => x.id !== id));
      }
      // PATCH /api/perfil — perfil COMPLETO + sincronização do nome na sessão
      // (filtros por papel usam sessao.nome; sem isso ficariam stale após
      // o paciente trocar o próprio nome).
      if (delta.perfilPacienteCompleto) {
        const completo = delta.perfilPacienteCompleto;
        setPacientePerfil(completo);
        setSessaoState((prev) =>
          prev.role === "paciente" && prev.id ? { ...prev, nome: completo.nome } : prev,
        );
      }
      // Medição (contrato delta — POST /api/medicoes)
      if (delta.medicao) {
        const m = delta.medicao;
        const mapeada: Medicao = {
          id: m.id,
          tipo: m.tipo as Medicao["tipo"],
          valor1: m.valor1,
          valor2: m.valor2,
          criadoEm: m.criadoEm,
          quando: fmtCurta(m.criadoEm),
        };
        setMedicoes((prev) => (prev.some((x) => x.id === mapeada.id) ? prev : [...prev, mapeada]));
      }
      // Peso/altura sincronizados no perfil pela medição
      if (delta.perfilPaciente) {
        const p = delta.perfilPaciente;
        setPacientePerfil((prev) => ({ ...prev, ...(p.peso ? { peso: p.peso } : {}), ...(p.altura ? { altura: p.altura } : {}) }));
      }
      if (delta.notificacoes?.length) {
        const lidas = new Set(delta.notificacoes.filter((n) => n.lida).map((n) => n.id));
        if (lidas.size) {
          setNotificacoes((prev) =>
            prev.map((n) => (lidas.has(n.id) ? { ...n, lida: true } : n)),
          );
        }
        // Notificações novas criadas pela própria mutação (ainda não no estado)
        const novas = delta.notificacoes.filter((n) => n.lida === false);
        if (novas.length) {
          setNotificacoes((prev) => {
            const ids = new Set(prev.map((n) => n.id));
            const adicionaveis = novas
              .filter((n) => !ids.has(n.id))
              .map((n) => ({
                id: n.id,
                para: (n.paraRole?.toLowerCase() || undefined) as Notificacao["para"],
                tipo: n.tipo as Notificacao["tipo"],
                titulo: n.titulo,
                texto: n.texto,
                hora: fmtTicketData(n.createdAt),
                lida: n.lida,
              }));
            return adicionaveis.length ? [...adicionaveis, ...prev] : prev;
          });
        }
      }
      if (delta.audit && sessaoRef.current.role === "admin") {
        const a = delta.audit;
        const entrada: AuditLog = {
          id: a.id,
          ts: a.ts,
          acao: a.acao,
          categoria: a.categoria as AuditLog["categoria"],
          severidade: a.severidade as AuditLog["severidade"],
          usuario: a.usuario,
          role: a.role as Sessao["role"],
          entidade: a.entidade,
          entidadeId: a.entidadeId,
          detalhes: a.detalhes,
        };
        setAuditLogs((prev) => [entrada, ...prev.filter((x) => x.id !== entrada.id)]);
      }
      return true;
    },
    [aplicarEstadoFresco],
  );

  /**
   * Executa mutação na API e aplica a resposta ao store.
   * Contrato UNIFICADO (auditoria FASE 1): a resposta pode ser estado fresco
   * completo (tem `usuario` — carregarDados) OU delta (entidade única);
   * `aplicarDelta` decide. Qualquer OUTRA forma (ex.: {texto, etapa} da
   * triagem) é ignorada SEM quebrar o store — a mutação persistiu no
   * servidor e o estado local é recarregado pelo bootstrap/polling.
   */
  const mutar = useCallback(
    async (url: string, method: string, corpo?: unknown): Promise<boolean> => {
      const dados = await api<unknown>(url, {
        method,
        ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}),
      });
      if (!dados) return false;
      aplicarDelta(dados);
      return true;
    },
    [aplicarDelta],
  );

  /** Auditoria admin (C2): cadastro pelo admin devolve UMA vez as credenciais
   *  temporárias (senha aleatória). Exibe ao admin para repasse e descarta —
   *  nada fica guardado no estado do app. */
  const criarContaComCredenciais = useCallback(
    async (url: string, corpo: Record<string, unknown>): Promise<boolean> => {
      const dados = await api<Record<string, unknown> & {
        credenciais?: { email: string; senhaTemporaria: string };
      }>(url, { method: "POST", body: JSON.stringify(corpo) });
      if (!dados) return false;
      const { credenciais, ...delta } = dados;
      aplicarDelta(delta);
      if (credenciais) {
        const texto = `Login: ${credenciais.email}\nSenha temporária: ${credenciais.senhaTemporaria}`;
        toast.success("Conta criada — anote a senha temporária (exibida só agora)", {
          description: `Login: ${credenciais.email} • Senha temporária: ${credenciais.senhaTemporaria}`,
          duration: Infinity,
          closeButton: true,
          action: {
            label: "Copiar",
            onClick: () => void navigator.clipboard?.writeText(texto).catch(() => {}),
          },
        });
      }
      return true;
    },
    [aplicarDelta],
  );

  /** Registra medição (peso/altura/PA) — devolve true se o servidor confirmou.
   *  Auditoria é gerada pelo servidor. Contrato delta: aplica a medição e o
   *  peso/altura sincronizados sem recarregar o estado inteiro. */
  const registrarMedicao = useCallback(
    async (tipo: "peso" | "altura" | "pa", valor1: number, valor2?: number) => {
      const d = await api<DeltaWire>("/api/medicoes", {
        method: "POST",
        body: JSON.stringify({
          tipo,
          valor1,
          ...(valor2 !== undefined ? { valor2 } : {}),
        }),
      });
      if (!d) return false;
      aplicarDelta(d);
      return true;
    },
    [aplicarDelta],
  );

  const excluirExame = useCallback(
    (id: string) => void mutar("/api/exames", "DELETE", { id }),
    [mutar],
  );

  const documentosVisiveis = useMemo(() => {
    // M-9: paciente filtra pelo IDENTIFICADOR (homônimos); nome é fallback
    // apenas para documentos legados sem pacienteId.
    if (sessao.role === "paciente") {
      return documentos.filter((d) => (d.pacienteId ? d.pacienteId === sessao.id : d.paciente === sessao.nome));
    }
    if (sessao.role === "medico") {
      const pacientesVinculados = new Set(
        consultas.filter((c) => c.medico === sessao.nome).map((c) => c.paciente),
      );
      return documentos.filter(
        (d) => d.medico === sessao.nome || pacientesVinculados.has(d.paciente),
      );
    }
    return documentos;
  }, [documentos, consultas, sessao]);

  const notificacoesVisiveis = useMemo(
    () => notificacoes.filter((n) => !n.para || n.para === sessao.role),
    [notificacoes, sessao],
  );

  const consentimentosVisiveis = useMemo(() => {
    if (sessao.role === "admin") return consentimentos;
    if (sessao.role === "paciente") return consentimentos.filter((c) => c.paciente === sessao.nome);
    return consentimentos.filter((c) => c.quem === sessao.nome);
  }, [consentimentos, sessao]);

  /** Registro de eventos leves de interface (ex.: exportação de PDF).
   *  O servidor só aceita ações da whitelist e força categoria/severidade —
   *  por isso apenas acao/detalhes são enviados. Contrato delta: devolve
   *  APENAS a linha criada (sem recarregar o app a cada exportação). */
  const registrarAudit = useCallback(
    async (log: Omit<AuditLog, "id" | "ts" | "usuario" | "role">) => {
      const d = await api<DeltaWire>("/api/auditoria", {
        method: "POST",
        body: JSON.stringify({
          acao: log.acao,
          detalhes: log.detalhes,
        }),
      });
      if (d) aplicarDelta(d);
    },
    [aplicarDelta],
  );

  /** Contrato delta: PATCH /api/notificacoes devolve APENAS a(s) notificação(ões) marcada(s). */
  const marcarLida = useCallback(
    async (id: string) => {
      const d = await api<DeltaWire>("/api/notificacoes", {
        method: "PATCH",
        body: JSON.stringify({ id }),
      });
      aplicarDelta(d);
    },
    [aplicarDelta],
  );

  const marcarTodasLidas = useCallback(
    async () => {
      const d = await api<DeltaWire>("/api/notificacoes", {
        method: "PATCH",
        body: JSON.stringify({ todas: true }),
      });
      aplicarDelta(d);
    },
    [aplicarDelta],
  );

  /** Contrato delta: PATCH /api/consultas/[id] devolve APENAS a consulta
   *  atualizada; notificações e auditoria são geradas pelo servidor. */
  const mutarConsultaDelta = useCallback(
    async (id: string, corpo: Record<string, unknown>) => {
      const d = await api<DeltaWire>(`/api/consultas/${id}`, {
        method: "PATCH",
        body: JSON.stringify(corpo),
      });
      aplicarDelta(d);
      return d !== null;
    },
    [aplicarDelta],
  );

  const cancelarConsulta = useCallback(
    (id: string, motivo: string) => mutarConsultaDelta(id, { acao: "cancelar", motivo }),
    [mutarConsultaDelta],
  );

  // Com multa (≤24 h) o servidor responde 402 { usar: "remarcacao" }: `api` mostra o toast e devolve false.
  const remarcarConsulta = useCallback(
    (id: string, data: string, hora: string) => mutarConsultaDelta(id, { acao: "remarcar", data, hora }),
    [mutarConsultaDelta],
  );

  const concluirConsulta = useCallback(
    (id: string, resumo?: string) => {
      void mutarConsultaDelta(id, { acao: "concluir", resumo });
    },
    [mutarConsultaDelta],
  );

  const adicionarConsulta = useCallback(
    async (
      c: Omit<Consulta, "id" | "status" | "ts">,
      // Retorno (Teleconsulta v2): vínculo com a consulta de origem (ver lib/atendimento-tipo.ts).
      vinculo?: { tipoAtendimento: "retorno"; consultaOrigemId: string },
    ): Promise<ResultadoConsultaCriada> => {
      // Médico identificado por ID quando o chamador o tem (nunca por nome —
      // homônimos existem); a busca por nome fica só como último recurso.
      const medicoId = c.medicoId ?? medicosRef.current.find((m) => m.nome === c.medico)?.id;
      if (!medicoId) {
        toast.error("Médico não encontrado para o agendamento.");
        return { ok: false };
      }
      // Status e pagamento são decididos PELO SERVIDOR: o pagamento confirma
      // a consulta (gateway simulado no ato; webhook real depois) e a triagem
      // (anamnese) fica disponível até 5 minutos antes do horário. Contrato
      // delta: devolve apenas a consulta criada + anamnese + pagamento + efeitos.
      const d = await api<DeltaWire>("/api/consultas", {
        method: "POST",
        body: JSON.stringify({
          medicoId,
          data: c.data,
          hora: c.hora,
          motivoConsulta: c.motivoConsulta,
          valor: c.valor,
          ...(vinculo ?? {}),
        }),
      });
      if (!d) return { ok: false };
      aplicarDelta(d);
      // B-05: repassa o flag para quem chama abrir o checkout (antes era
      // descartado e a folha fechava dizendo "Retorno marcado").
      return { ok: true, consultaId: d.consultaCriada, pagarComCartao: d.pagarComCartao === true };
    },
    [aplicarDelta],
  );

  /** Conclui a triagem (anamnese) e envia ao médico (servidor notifica médico + paciente). */
  const concluirAnamnese = useCallback(
    async (consultaId: string) => {
      return mutar("/api/anamnese", "PATCH", { consultaId, acao: "concluir" });
    },
    [mutar],
  );

  const pularAnamnese = useCallback(
    async (consultaId: string) => {
      return mutar("/api/anamnese", "PATCH", { consultaId, acao: "pular" });
    },
    [mutar],
  );

  /** Registra um documento anexado durante a anamnese. */
  const registrarDocAnamnese = useCallback(
    (consultaId: string, doc: { nome: string; tipo: string; exameImportado: boolean; resumo?: string }) => {
      void mutar("/api/anamnese", "PATCH", { consultaId, acao: "documento", documento: doc });
    },
    [mutar],
  );

  const adicionarArquivo = useCallback(
    (a: Omit<Arquivo, "id" | "data"> & { file?: File; consultaId?: string }) => {
      if (a.file) {
        const fd = new FormData();
        fd.append("file", a.file);
        fd.append("nome", a.nome);
        fd.append("tipo", a.tipo);
        fd.append("consulta", a.consulta || "");
        if (a.pacienteId) fd.append("pacienteId", a.pacienteId);
        if (a.consultaId) fd.append("consultaId", a.consultaId);
        void (async () => {
          try {
            const res = await fetch("/api/arquivos", { method: "POST", body: fd, credentials: "include" });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
              toast.error(json?.erro || "Falha ao enviar arquivo");
              return;
            }
            if (json?.arquivo) {
              setArquivos((prev) => {
                const row = mapArquivo(json.arquivo);
                if (prev.some((x) => x.id === row.id)) return prev;
                return [row, ...prev];
              });
              toast.success(json.arquivo.storagePath ? "Arquivo salvo no Storage" : "Arquivo registrado");
            }
          } catch {
            toast.error("Falha de rede ao enviar arquivo");
          }
        })();
        return;
      }
      void mutar("/api/arquivos", "POST", {
        nome: a.nome,
        tipo: a.tipo,
        tamanhoKb: a.tamanhoKb,
        enviadoPor: a.enviadoPor,
        consulta: a.consulta,
        ...(a.pacienteId ? { pacienteId: a.pacienteId } : {}),
        ...(a.consultaId ? { consultaId: a.consultaId } : {}),
      });
    },
    [mutar],
  );

  const emitirDocumento = useCallback(
    (d: Omit<Documento, "id" | "data"> & { consultaId?: string }, pacienteIdExplicito?: string) => {
      // Paciente identificado por ID (nunca por nome — homônimos existem):
      // 1º ID explícito do chamador, depois busca por nome (último recurso).
      const pacienteId =
        pacienteIdExplicito ??
        consultasRef.current.find((c) => c.paciente === d.paciente)?.pacienteId ??
        pacientesRef.current.find((p) => p.nome === d.paciente)?.id;
      if (!pacienteId) {
        toast.error("Paciente não encontrado para o documento.");
        return;
      }
      void mutar("/api/documentos", "POST", {
        tipo: d.tipo,
        titulo: d.titulo,
        conteudo: d.conteudo,
        pacienteId,
        // B-12: vínculo com a consulta em que o documento foi emitido.
        consultaId: d.consultaId ?? null,
        medicamento: d.medicamento,
        posologia: d.posologia,
        duracao: d.duracao,
        observacoes: d.observacoes,
        cid: d.cid,
        // Flag de controlado: repassado à API (undefined é descartado pelo
        // JSON.stringify; a API só o grava para tipo "receita", default false).
        controlado: d.controlado,
      });
    },
    [mutar],
  );

  const avaliarConsulta = useCallback(
    (a: Omit<Avaliacao, "id" | "quando" | "ts">, medicoIdExplicito?: string) => {
      // Médico por ID explícito do chamador; nome só como último recurso.
      const medicoId = medicoIdExplicito ?? medicosRef.current.find((m) => m.nome === a.medico)?.id;
      if (!medicoId) {
        toast.error("Médico não encontrado para a avaliação.");
        return;
      }
      void mutar("/api/avaliacoes", "POST", {
        medicoId,
        nota: a.nota,
        comentario: a.comentario,
        pontualidade: a.pontualidade,
        atencao: a.atencao,
        clareza: a.clareza,
      });
    },
    [mutar],
  );

  const registrarConsentimento = useCallback(
    async (c: Omit<Consentimento, "id" | "quando" | "quem" | "perfil">): Promise<boolean> => {
      // A9 (LGPD): aguardável de propósito — o PDF do prontuário só é gerado
      // DEPOIS que o servidor confirma este registro; em falha devolve false
      // e nenhum arquivo sai sem a trilha de consentimento.
      return mutar("/api/consentimentos", "POST", {
        finalidade: c.finalidade,
        documentos: c.documentos,
        aceito: c.aceito,
        ...(c.paciente
          ? { pacienteId: pacientesRef.current.find((p) => p.nome === c.paciente)?.id }
          : {}),
      });
    },
    [mutar],
  );

  const adicionarTicket = useCallback(
    (t: Omit<TicketSuporte, "id" | "data" | "status">) =>
      mutar("/api/tickets", "POST", {
        assunto: t.assunto,
        categoria: t.categoria,
        mensagem: t.mensagem,
      }),
    [mutar],
  );

  const responderTicket = useCallback(
    (id: string, resposta: string) => mutar(`/api/tickets/${id}`, "PATCH", { resposta }),
    [mutar],
  );

  const adicionarLembrete = useCallback(
    async (l: Omit<Lembrete, "id" | "feito">): Promise<boolean> => {
      const d = await api<DeltaWire>("/api/lembretes", {
        method: "POST",
        body: JSON.stringify({
          titulo: l.titulo,
          horario: l.horario,
          tipo: l.tipo,
          frequencia: l.frequencia,
          medicamento: l.medicamento,
        }),
      });
      if (!d) return false;
      aplicarDelta(d);
      return true;
    },
    [aplicarDelta],
  );

  const alternarLembrete = useCallback(
    (id: string) => {
      const l = lembretesRef.current.find((x) => x.id === id);
      void (async () => {
        // F7: alterna sobre o feito RESOLVIDO (o de ontem já vale como
        // pendente hoje) — senão o primeiro toque do dia "desmarcaria"
        // um feito que a tela já mostra como pendente.
        const d = await api<DeltaWire>(`/api/lembretes/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ feito: !(l ? resolverFeito(l) : false) }),
        });
        if (d) aplicarDelta(d);
      })();
    },
    [aplicarDelta],
  );

  const removerLembrete = useCallback(
    (id: string) => {
      void (async () => {
        const d = await api<DeltaWire>(`/api/lembretes/${id}`, { method: "DELETE" });
        if (d) aplicarDelta(d);
      })();
    },
    [aplicarDelta],
  );

  const atualizarPacientePerfil = useCallback(
    (p: Partial<PacientePerfil>) => mutar("/api/perfil", "PATCH", { ...p }),
    [mutar],
  );

  const atualizarMedico = useCallback(
    (id: string, dados: Partial<Medico>) => {
      void mutar(`/api/medicos/${id}`, "PATCH", {
        acao: "atualizar",
        ...dados,
      });
    },
    [mutar],
  );

  const aprovarMedico = useCallback(
    (id: string) => {
      void mutar(`/api/medicos/${id}`, "PATCH", { acao: "aprovar" });
    },
    [mutar],
  );

  const suspenderMedico = useCallback(
    (id: string) => void mutar(`/api/medicos/${id}`, "PATCH", { acao: "suspender" }),
    [mutar],
  );

  /** LGPD — operações IRREVERSÍVEIS: paciente SEMPRE por ID. Não há mais
   *  fallback por nome (homônimos levariam a anonimizar a pessoa errada). */
  const anonimizarPaciente = useCallback(
    (pacienteId: string) => mutar("/api/admin/lgpd", "POST", { acao: "anonimizar", pacienteId }),
    [mutar],
  );

  const excluirDadosPaciente = useCallback(
    (pacienteId: string) => mutar("/api/admin/lgpd", "POST", { acao: "excluir", pacienteId }),
    [mutar],
  );

  const adicionarPaciente = useCallback(
    (p: Omit<PacienteRegistro, "id" | "desde">) =>
      criarContaComCredenciais("/api/pacientes", {
        nome: p.nome,
        email: p.email,
        telefone: p.telefone,
        cpf: p.cpf,
        idade: p.idade,
        // "YYYY-MM-DD" ou null; o servidor valida e grava como data pura.
        dataNascimento: p.dataNascimento ?? null,
        genero: p.genero,
        convenio: p.convenio,
        status: p.status,
      }),
    [criarContaComCredenciais],
  );

  const atualizarPaciente = useCallback(
    (id: string, dados: Partial<PacienteRegistro>) => {
      void mutar(`/api/pacientes/${id}`, "PATCH", { ...dados });
    },
    [mutar],
  );

  const excluirPaciente = useCallback(
    (id: string) => void mutar(`/api/pacientes/${id}`, "DELETE"),
    [mutar],
  );

  const adicionarMedico = useCallback(
    (m: Omit<Medico, "id" | "avaliacao" | "numAvaliacoes">) => {
      void criarContaComCredenciais("/api/medicos", {
        nome: m.nome,
        crm: m.crm,
        especialidade: m.especialidade,
        subespecialidades: m.subespecialidades,
        valor: m.valor,
        formacao: m.formacao,
        experiencia: m.experiencia,
        idiomas: m.idiomas,
        bio: m.bio,
        horariosDisponiveis: m.horariosDisponiveis,
        status: m.status,
      });
    },
    [criarContaComCredenciais],
  );

  const excluirMedico = useCallback(
    (id: string) => void mutar(`/api/medicos/${id}`, "DELETE"),
    [mutar],
  );

  const refletirPagamentoConsulta = useCallback((id: string, status: string) => {
    const st = statusDeConsultaPaga(status);
    if (!st) return;
    setConsultas((prev) => prev.map((c) => (c.id === id && c.pago !== true ? { ...c, pago: true, status: st } : c)));
  }, []);

  const atualizarConsulta = useCallback(
    (id: string, dados: Partial<Consulta>) => {
      // Médico identificado por ID (nunca por nome — homônimos existem).
      const medicoId = dados.medico
        ? medicosRef.current.find((m) => m.nome === dados.medico)?.id
        : undefined;
      void mutarConsultaDelta(id, {
        acao: "atualizar",
        data: dados.data,
        hora: dados.hora,
        ...(medicoId ? { medicoId } : {}),
        especialidade: dados.especialidade,
        status: dados.status,
        pago: dados.pago,
        valor: dados.valor,
      });
    },
    [mutarConsultaDelta],
  );

  /** Contrato delta: POST /api/mensagens devolve APENAS a mensagem criada.
   *  Resolve `true` só quando o servidor aceitou — quem envia aguarda para
   *  só limpar o texto digitado com a confirmação (A8). */
  const enviarMensagem = useCallback(
    async (paraId: string, texto: string): Promise<boolean> => {
      const d = await api<DeltaWire>("/api/mensagens", {
        method: "POST",
        body: JSON.stringify({ paraId, texto }),
      });
      if (!d) return false;
      aplicarDelta(d);
      return true;
    },
    [aplicarDelta],
  );

  /** Contrato delta: PATCH /api/mensagens devolve APENAS as mensagens com
   *  recibo de leitura atualizado — a conversa aberta não recarrega o app. */
  const marcarConversaLida = useCallback(
    (comUsuarioId: string) => {
      void (async () => {
        const d = await api<DeltaWire>("/api/mensagens", {
          method: "PATCH",
          body: JSON.stringify({ comUsuarioId }),
        });
        if (d) aplicarDelta(d);
      })();
    },
    [aplicarDelta],
  );

  // Realtime Supabase: mensagens (broadcast) — complementa o polling
  useEffect(() => {
    if (!autenticado || !sessao.id) return;
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return;
    let limpar: (() => void) | undefined;
    let cancelado = false;
    (async () => {
      try {
        const parar = await assinarCanalPrivadoUsuario("mensagens", (ch) =>
          ch.on("broadcast", { event: "nova_mensagem" }, ({ payload }) => {
            if (!payload || typeof payload !== "object") return;
            const row = payload as Parameters<typeof fmtMensagem>[0];
            if (!row?.id) return;
            mesclarMensagens([row]);
          }),
        );
        if (cancelado) parar?.();
        else limpar = parar;
      } catch (e) {
        console.warn("[Realtime] mensagens indisponível", e);
      }
    })();
    return () => {
      cancelado = true;
      limpar?.();
    };
  }, [autenticado, sessao.id, mesclarMensagens]);

  // Realtime Supabase: notificações dirigidas
  useEffect(() => {
    if (!autenticado || !sessao.id) return;
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return;
    let limpar: (() => void) | undefined;
    let cancelado = false;
    (async () => {
      try {
        const parar = await assinarCanalPrivadoUsuario("notificacoes", (ch) =>
          ouvirChamadaRecebida(ch, sessao.role).on("broadcast", { event: "nova_notificacao" }, ({ payload }) => {
            if (!payload || typeof payload !== "object") return;
            const n = payload as {
              id?: string;
              paraRole?: string | null;
              tipo?: string;
              titulo?: string;
              texto?: string;
              lida?: boolean;
              createdAt?: string;
            };
            if (!n.id || !n.titulo) return;
            setNotificacoes((prev) => {
              if (prev.some((x) => x.id === n.id)) return prev;
              const mapped = mapNotificacao({
                id: n.id,
                paraRole: n.paraRole ?? null,
                tipo: n.tipo || "mensagem",
                titulo: n.titulo,
                texto: n.texto || "",
                lida: !!n.lida,
                createdAt: n.createdAt || new Date().toISOString(),
              } as EstadoFresco["notificacoes"][number]);
              return [mapped, ...prev];
            });
            toast.message(n.titulo, { description: n.texto?.slice(0, 120) });
          }),
        );
        if (cancelado) parar?.();
        else limpar = parar;
      } catch (e) {
        console.warn("[Realtime] notificações indisponível", e);
      }
    })();
    return () => {
      cancelado = true;
      limpar?.();
    };
  }, [autenticado, sessao.id, sessao.role]);


  const value = useMemo<Store>(
    () => ({
      sessao,
      autenticado,
      carregando,
      erroCarga,
      tentarNovamenteCarga,
      precisaTrocarSenha,
      trocarSenha,
      entrar,
      cadastrar,
      sair,
      consultas,
      arquivos,
      notificacoes,
      documentos,
      medicos,
      tickets,
      lembretes,
      pacientePerfil,
      documentosVisiveis,
      naoLidas: notificacoesVisiveis.filter((n) => !n.lida).length,
      notificacoesVisiveis,
      mensagens,
      suporte,
      naoLidasMensagens: mensagens.filter((m) => !m.minha && !m.lida).length,
      enviarMensagem,
      marcarConversaLida,
      emitirDocumento,
      cancelarConsulta,
      remarcarConsulta,
      concluirConsulta,
      adicionarConsulta,
      adicionarArquivo,
      marcarLida,
      marcarTodasLidas,
      consentimentos,
      consentimentosVisiveis,
      registrarConsentimento,
      avaliacoes,
      avaliarConsulta,
      adicionarTicket,
      responderTicket,
      adicionarLembrete,
      alternarLembrete,
      removerLembrete,
      atualizarPacientePerfil,
      atualizarMedico,
      aprovarMedico,
      suspenderMedico,
      auditLogs,
      registrarAudit,
      anonimizarPaciente,
      excluirDadosPaciente,
      pacientes,
      medicoes, exames, registrarMedicao, aplicarEstadoFresco, aplicarDelta, excluirExame,
      anamneses, concluirAnamnese, pularAnamnese, registrarDocAnamnese,
      adicionarPaciente,
      atualizarPaciente,
      excluirPaciente,
      adicionarMedico,
      excluirMedico,
      atualizarConsulta,
      refletirPagamentoConsulta,
    }),
    [
      sessao, autenticado, carregando, erroCarga, tentarNovamenteCarga, precisaTrocarSenha, trocarSenha, entrar, cadastrar, sair,
      consultas, arquivos, notificacoes, notificacoesVisiveis, documentos, medicos,
      tickets, lembretes, pacientePerfil, documentosVisiveis,
      mensagens, suporte, enviarMensagem, marcarConversaLida,
      emitirDocumento, cancelarConsulta, remarcarConsulta, concluirConsulta,
      adicionarConsulta, adicionarArquivo, marcarLida, marcarTodasLidas,
      consentimentos, consentimentosVisiveis, registrarConsentimento, avaliacoes, avaliarConsulta,
      adicionarTicket, responderTicket, adicionarLembrete, alternarLembrete, removerLembrete,
      atualizarPacientePerfil, atualizarMedico, aprovarMedico, suspenderMedico,
      auditLogs, registrarAudit, anonimizarPaciente, excluirDadosPaciente,
      pacientes, medicoes, exames, registrarMedicao, aplicarEstadoFresco, aplicarDelta, excluirExame,
      anamneses, concluirAnamnese, pularAnamnese, registrarDocAnamnese,
      adicionarPaciente, atualizarPaciente, excluirPaciente,
      adicionarMedico, excluirMedico, atualizarConsulta, refletirPagamentoConsulta,
    ],
  );

  return <BionContext.Provider value={value}>{children}</BionContext.Provider>;
}

export function useBion() {
  const ctx = useContext(BionContext);
  if (!ctx) throw new Error("useBion deve ser usado dentro de BionProvider");
  return ctx;
}
