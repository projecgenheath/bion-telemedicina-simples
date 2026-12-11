import "server-only";
import { db } from "@/lib/db";
import { medicoAindaSemConfigurar, naJanelaDoLembrete, naJanelaDos30Min } from "@/lib/email/configuracao-medico";
import { registrarAudit } from "@/lib/server/auth";
import { enviarEmailConsultaAgendada, enviarEmailConsultaEm30Min, enviarEmailLembreteConfiguracao } from "@/lib/server/email";

const LOTE = 5;

/**
 * E-mails que não nascem de um clique: lembrete 24 h depois da aprovação
 * (agenda ou preço ainda no valor inicial) e aviso ~30 min antes da consulta.
 * Cada um sai uma vez. A marca fica na auditoria.
 */
export async function rodarEmailsAgendados(agora: Date): Promise<{ lembretes: number; avisos30: number }> {
  const [lembretes, avisos30] = await Promise.all([
    lembretesDeConfiguracao(agora).catch((e) => {
      console.error("[email] lembrete de configuração:", e instanceof Error ? e.message : e);
      return 0;
    }),
    avisosDeConsulta(agora).catch((e) => {
      console.error("[email] aviso de 30 min:", e instanceof Error ? e.message : e);
      return 0;
    }),
  ]);
  return { lembretes, avisos30 };
}

async function jaEnviou(acao: string, entidadeId: string): Promise<boolean> {
  const row = await db.auditLog.findFirst({ where: { acao, entidadeId }, select: { id: true } });
  return !!row;
}

/** Uma vez, quando o pagamento confirma a consulta. Falha de e-mail não desfaz o pagamento. */
export async function enviarEmailConsultaAgendadaUmaVez(consultaId: string): Promise<void> {
  if (await jaEnviou("EMAIL_CONSULTA_AGENDADA", consultaId)) return;
  const c = await db.consulta.findUnique({
    where: { id: consultaId },
    select: {
      id: true,
      status: true,
      pago: true,
      dataInicio: true,
      especialidade: true,
      valor: true,
      paciente: { select: { nome: true, email: true } },
      medico: { select: { nome: true, perfilMedico: { select: { crm: true } } } },
    },
  });
  if (!c || c.status !== "confirmada" || !c.pago) return;
  const r = await enviarEmailConsultaAgendada(c.paciente.email, {
    pacienteNome: c.paciente.nome,
    medicoNome: c.medico.nome,
    especialidade: c.especialidade,
    crm: c.medico.perfilMedico?.crm ?? "",
    inicio: c.dataInicio,
    valorReais: c.valor,
    urlApp: "",
  });
  await registrarAudit(null, {
    acao: r.ok ? "EMAIL_CONSULTA_AGENDADA" : "EMAIL_CONSULTA_AGENDADA_FALHOU",
    categoria: "consulta",
    severidade: r.ok ? "info" : "warning",
    entidade: "consulta",
    entidadeId: c.id,
    detalhes: r.ok ? `Consulta marcada enviada para ${c.paciente.email}` : `Consulta marcada não enviada (${r.motivo})`,
  });
}

async function lembretesDeConfiguracao(agora: Date): Promise<number> {
  const desde = new Date(agora.getTime() - 7 * 24 * 60 * 60 * 1000);
  const ate = new Date(agora.getTime() - 24 * 60 * 60 * 1000);
  const aprovacoes = await db.auditLog.findMany({
    where: { acao: "MEDICO_APROVADO", createdAt: { gte: desde, lte: ate }, entidadeId: { not: null } },
    select: { entidadeId: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: 30,
  });
  let enviados = 0;
  for (const a of aprovacoes) {
    if (enviados >= LOTE) break;
    const id = a.entidadeId;
    if (!id || !naJanelaDoLembrete(a.createdAt, agora)) continue;
    if (await jaEnviou("EMAIL_LEMBRETE_CONFIG_MEDICO", id)) continue;
    const medico = await db.user.findUnique({
      where: { id },
      select: {
        nome: true,
        email: true,
        status: true,
        role: true,
        perfilMedico: { select: { status: true, valor: true, horariosDisponiveis: true } },
      },
    });
    const perfil = medico?.perfilMedico;
    if (!medico || medico.role !== "MEDICO" || medico.status !== "ativo" || perfil?.status !== "ativo") continue;
    if (!medicoAindaSemConfigurar(perfil.valor, perfil.horariosDisponiveis)) continue;
    const r = await enviarEmailLembreteConfiguracao(medico.nome, medico.email, perfil.valor, perfil.horariosDisponiveis);
    await registrarAudit(null, {
      acao: r.ok ? "EMAIL_LEMBRETE_CONFIG_MEDICO" : "EMAIL_LEMBRETE_CONFIG_MEDICO_FALHOU",
      categoria: "admin",
      severidade: r.ok ? "info" : "warning",
      entidade: "medico",
      entidadeId: id,
      detalhes: r.ok ? `Lembrete de agenda e preço enviado para ${medico.email}` : `Lembrete não enviado (${r.motivo})`,
    });
    if (r.ok) enviados += 1;
  }
  return enviados;
}

async function avisosDeConsulta(agora: Date): Promise<number> {
  const inicio = new Date(agora.getTime() + 25 * 60 * 1000);
  const fim = new Date(agora.getTime() + 35 * 60 * 1000);
  const consultas = await db.consulta.findMany({
    where: { status: "confirmada", pago: true, dataInicio: { gte: inicio, lte: fim } },
    select: {
      id: true,
      dataInicio: true,
      especialidade: true,
      valor: true,
      paciente: { select: { nome: true, email: true } },
      medico: { select: { nome: true, perfilMedico: { select: { crm: true } } } },
    },
    take: LOTE,
  });
  let enviados = 0;
  for (const c of consultas) {
    if (!naJanelaDos30Min(c.dataInicio, agora)) continue;
    if (await jaEnviou("EMAIL_CONSULTA_30MIN", c.id)) continue;
    const r = await enviarEmailConsultaEm30Min(c.paciente.email, {
      pacienteNome: c.paciente.nome,
      medicoNome: c.medico.nome,
      especialidade: c.especialidade,
      crm: c.medico.perfilMedico?.crm ?? "",
      inicio: c.dataInicio,
      valorReais: c.valor,
      urlApp: "",
    });
    await registrarAudit(null, {
      acao: r.ok ? "EMAIL_CONSULTA_30MIN" : "EMAIL_CONSULTA_30MIN_FALHOU",
      categoria: "consulta",
      severidade: r.ok ? "info" : "warning",
      entidade: "consulta",
      entidadeId: c.id,
      detalhes: r.ok ? `Aviso de 30 min enviado para ${c.paciente.email}` : `Aviso de 30 min não enviado (${r.motivo})`,
    });
    if (r.ok) enviados += 1;
  }
  return enviados;
}
