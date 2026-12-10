/**
 * Métricas do Centro de Comando e itens da Fila — funções PURAS sobre os
 * dados reais (store do bootstrap + /api/admin/repasses + /api/admin/reembolsos).
 * Nada inventado: o que o servidor não manda simplesmente não aparece.
 * "Hoje" é sempre o dia no fuso da clínica (America/Sao_Paulo).
 */
import type { AuditLog, Consulta, Medico, TicketSuporte } from "@/lib/bion-tipos";
import { estadoChamado, estadoReembolso, estadoRepasse, humanizar, maisUrgente, pesoTom, type Estado, type Tom } from "./rotulos";
import { brl, competenciaCurta, mesmoDia, rotuloDia, hora, diasDeDiferenca } from "./tempo";

const MIN = 60_000;
const DIA = 86_400_000;

/** "14:30" no mesmo dia; "amanhã às 09:00" quando o prazo vira o dia (a hora sozinha mentiria). */
const horaComDia = (ts: number, agora: number) => (mesmoDia(ts, agora) ? hora(ts) : `${rotuloDia(ts, agora)} às ${hora(ts)}`);

/* ------------------------------------------------------------------ */
/* Formatos vindos das rotas do admin (só o que a tela usa)            */
/* ------------------------------------------------------------------ */
export type RepasseWire = {
  id: string;
  medicoId: string;
  medico: string;
  competencia: string;
  status: string;
  liquidoCentavos: number;
  itens: number;
  fechadoEm: string | null;
};
export type RepassesResposta = {
  total: number;
  totalLiquidoCentavos: number;
  repasses: RepasseWire[];
};
export type ReembolsoWire = {
  id: string;
  status: string;
  valorCentavos: number;
  criadoEm: string;
  justificativa?: string;
  consulta: { id: string; especialidade: string; dataInicio: string; medico: string; paciente: string } | null;
};
export type ReembolsosResposta = { total: number; reembolsos: ReembolsoWire[] };
/** GET /api/admin/consultas/sem-desfecho: sem desfecho há mais de 24 h (fora do repasse até ganhar desfecho). */
export type SemDesfechoWire = {
  id: string;
  medicoId: string;
  medico: string;
  paciente: string;
  especialidade: string;
  dataInicio: string;
  status: string;
  pago: boolean;
  valor: number;
};
/** GET /api/admin/renovacoes/pendentes: só contagem e ids (sem dados de saúde). */
export type RenovacoesPendentesResposta = { total: number; horas: number; ids: string[]; maisAntigoEm: string | null };
export type SemDesfechoResposta = { total: number; horas: number; consultas: SemDesfechoWire[] };
/** GET /api/admin/consultas/chamadas-nao-atendidas: toque recusado ou 3 tentativas expiradas (últimas 24 h, sem desfecho). */
export type NaoAtendidaWire = {
  consultaId: string;
  dataInicio: string;
  medico: string;
  paciente: string;
  especialidade: string;
  quem: { papel: "paciente" | "medico"; nome: string; motivo: "recusada" | "expirada"; em: string }[];
};
/** GET /api/admin/consultas/evolucao-pendente: paciente na sala e o médico com evolução em aberto de consulta anterior. */
export type EvolucaoPendenteWire = {
  consultaId: string;
  dataInicio: string;
  medico: string;
  paciente: string;
  especialidade: string;
  esperandoDesde: string | null;
  pendentes: { consultaId: string; paciente: string; status: "rascunho"; dataInicio: string }[];
};
export type EvolucaoPendenteResposta = { total: number; disponivel: boolean; consultas: EvolucaoPendenteWire[] };
export type NaoAtendidasResposta = { total: number; horas: number; consultas: NaoAtendidaWire[] };
/** GET /api/admin/consultas/esperas-medico: paciente na sala esperando o médico (ativa ou expirada sem escolha). */
export type EsperaMedicoWire = {
  consultaId: string;
  status: "aguardando" | "expirada";
  iniciadaEm: string;
  expiraEm: string;
  dataInicio: string;
  medico: string;
  paciente: string;
  especialidade: string;
};
export type EsperasMedicoResposta = { total: number; consultas: EsperaMedicoWire[] };

/** Valor da consulta como chega do store ("R$ 150" | "R$ 150,5" | "R$ 1.234,56") → centavos. */
export function centavosDoValor(valor: string | null | undefined): number {
  const t = String(valor ?? "").replace(/[^\d,.]/g, "");
  if (!t) return 0;
  const [inteiro, frac = ""] = t.split(",");
  const reais = Number(inteiro.replace(/\./g, ""));
  const cent = Number((frac + "00").slice(0, 2));
  return Number.isFinite(reais) && Number.isFinite(cent) ? reais * 100 + cent : 0;
}

/* ------------------------------------------------------------------ */
/* Hoje                                                                */
/* ------------------------------------------------------------------ */
const EM_ABERTO: Consulta["status"][] = ["confirmada", "pendente_anamnese", "em_espera"];

export type ResumoHoje = {
  total: number; // consultas do dia (inclui canceladas)
  agendadas: number; // ainda vão acontecer ou estão acontecendo
  concluidas: number;
  canceladas: number;
  reagendar: number; // aguardando reagendamento
  faltas: number; // falta_paciente
  aoVivo: Consulta[]; // começaram há até 30 min ou começam em até 30 min
  proximas: Consulta[]; // restantes do dia, em ordem de horário
  pagas: number; // só com valor > 0 (retorno grátis fica de fora)
  brutoPagoCentavos: number; // soma do valor de tabela das consultas pagas do dia
};

export function resumoHoje(consultas: Consulta[], agora: number): ResumoHoje {
  const hoje = consultas.filter((c) => Number.isFinite(c.ts) && mesmoDia(c.ts, agora));
  const abertas = hoje.filter((c) => EM_ABERTO.includes(c.status));
  // Valor 0 (retorno grátis, #84) nasce "paga" sem cobrança: não conta como paga nem como receita.
  const pagas = hoje.filter((c) => c.pago && c.status !== "cancelada" && centavosDoValor(c.valor) > 0);
  const emEspera = (c: Consulta) => c.status === "em_espera";
  // Quem está na sala não pode "sumir" só porque passou dos 30 min: em_espera
  // conta como em andamento a qualquer hora do dia; a janela de 30 min vale
  // para as demais (confirmada/pendente_anamnese).
  const aoVivo = abertas
    .filter((c) => emEspera(c) || (c.ts >= agora - 30 * MIN && c.ts <= agora + 30 * MIN))
    .sort((a, b) => a.ts - b.ts);
  return {
    total: hoje.length,
    agendadas: abertas.length,
    concluidas: hoje.filter((c) => c.status === "concluida").length,
    canceladas: hoje.filter((c) => c.status === "cancelada").length,
    reagendar: hoje.filter((c) => c.status === "aguardando_reagendamento").length,
    faltas: hoje.filter((c) => c.status === "falta_paciente").length,
    aoVivo,
    proximas: abertas.filter((c) => c.ts > agora - 30 * MIN || emEspera(c)).sort((a, b) => a.ts - b.ts),
    pagas: pagas.length,
    brutoPagoCentavos: pagas.reduce((s, c) => s + centavosDoValor(c.valor), 0),
  };
}

/** Consultas por dia nos últimos `dias` dias (fuso da clínica), do mais antigo ao de hoje. */
export function serieDiaria(consultas: Consulta[], agora: number, dias = 14): { rotulo: string; total: number }[] {
  const out: { rotulo: string; total: number }[] = [];
  for (let i = dias - 1; i >= 0; i--) {
    const dia = agora - i * DIA;
    out.push({
      rotulo: rotuloDia(dia, agora),
      total: consultas.filter((c) => c.status !== "cancelada" && Number.isFinite(c.ts) && mesmoDia(c.ts, dia)).length,
    });
  }
  return out;
}

/** Especialidades com consultas reais nos últimos 30 dias (hoje incluído), sem canceladas. */
export function especialidades30d(consultas: Consulta[], agora: number): { nome: string; total: number; pct: number }[] {
  const conta = new Map<string, number>();
  for (const c of consultas) {
    if (c.status === "cancelada" || !Number.isFinite(c.ts)) continue;
    const n = diasDeDiferenca(c.ts, agora);
    if (n > 0 || n < -29) continue;
    const nome = (c.especialidade || "").trim() || "Sem especialidade";
    conta.set(nome, (conta.get(nome) ?? 0) + 1);
  }
  const total = [...conta.values()].reduce((a, b) => a + b, 0);
  return [...conta.entries()]
    .map(([nome, n]) => ({ nome, total: n, pct: total ? Math.round((n / total) * 100) : 0 }))
    .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, "pt-BR"));
}

export function resumoMedicos(medicos: Medico[]) {
  return {
    ativos: medicos.filter((m) => m.status === "ativo").length,
    validacao: medicos.filter((m) => m.status === "pendente").length,
    suspensos: medicos.filter((m) => m.status === "suspenso").length,
  };
}

/* ------------------------------------------------------------------ */
/* Fila de decisões                                                    */
/* ------------------------------------------------------------------ */
export type CategoriaFila = "validacao" | "espera_medico" | "evolucao_pendente" | "nao_atendida" | "desfecho" | "renovacao" | "reembolso" | "repasse" | "chamado" | "sistema";
export const ROTULO_CATEGORIA: Record<CategoriaFila, string> = {
  validacao: "Validação",
  espera_medico: "Paciente esperando médico",
  evolucao_pendente: "Evolução pendente com paciente esperando",
  nao_atendida: "Chamada não atendida",
  desfecho: "Sem desfecho",
  renovacao: "Renovações",
  reembolso: "Reembolsos",
  repasse: "Repasses",
  chamado: "Chamados",
  sistema: "Sistema",
};

/**
 * Ações críticas de auditoria que REGISTRAM uma decisão já tomada (ou uma
 * consulta já feita): não esperam decisão nenhuma, então não entram na fila
 * de decisões — vivem na Auditoria e nas notificações. Falhas, pendências e
 * bloqueios de segurança continuam entrando.
 */
const DECISAO_JA_TOMADA = new Set([
  "MEDICO_APROVADO",
  "MEDICO_SUSPENSO",
  "MEDICO_ARQUIVADO",
  "MEDICO_ANONIMIZADO",
  "PACIENTE_ANONIMIZADO",
  "PACIENTE_ARQUIVADO_ANONIMIZADO",
  "PACIENTE_AUTOEXCLUSAO_ANONIMIZADO",
  "PACIENTE_DADOS_ANONIMIZADOS_ARQUIVADOS",
  "COFRE_CONSULTADO",
]);

export type ItemFila = {
  chave: string;
  categoria: CategoriaFila;
  tom: Tom;
  titulo: string;
  detalhe: string;
  chips: Estado[];
  ts?: number;
  /** View de destino (rotas.ts), com parâmetros opcionais ("admin-repasses?repasse=ID"); null = sem tela. */
  destino: string | null;
  /**
   * Decisão que a Fila resolve no próprio card. Sem isto, o toque só abre o módulo.
   * Repasse não entra: pagar não é gesto.
   */
  ref?: { tipo: "medico" | "reembolso" | "chamado" | "desfecho"; id: string };
};

export function montarFila(
  d: {
    medicos: Medico[];
    tickets: TicketSuporte[];
    auditLogs: AuditLog[];
    repasses: RepasseWire[] | null;
    reembolsos: ReembolsoWire[] | null;
    semDesfecho?: SemDesfechoWire[] | null;
    naoAtendidas?: NaoAtendidaWire[] | null;
    esperas?: EsperaMedicoWire[] | null;
    evolucaoPendente?: EvolucaoPendenteWire[] | null;
    renovacoes?: RenovacoesPendentesResposta | null;
  },
  agora: number,
): ItemFila[] {
  const itens: ItemFila[] = [];

  // Sem desfecho há mais de 24 h (o servidor já filtra; aqui só confere a idade):
  // fica fora do repasse até alguém dar o desfecho. Abre direto o "Corrigir desfecho".
  for (const c of d.semDesfecho ?? []) {
    const ts = Date.parse(c.dataInicio);
    if (!Number.isFinite(ts) || agora - ts < DIA) continue;
    itens.push({
      chave: `desfecho-${c.id}`,
      categoria: "desfecho",
      tom: "atencao",
      titulo: `Sem desfecho · ${c.paciente}`,
      detalhe: [c.medico, c.especialidade, `${rotuloDia(ts, agora)} ${hora(ts)}`].filter(Boolean).join(" · "),
      chips: [{ rotulo: "Sem desfecho", tom: "atencao" }, c.pago ? { rotulo: "Pago · fora do repasse", tom: "dinheiro" } : { rotulo: "Não pago", tom: "neutro" }],
      ts,
      destino: `admin-agendamentos?consulta=${encodeURIComponent(c.id)}&acao=desfecho`,
      ref: { tipo: "desfecho", id: c.id },
    });
  }

  // Paciente na sala esperando o médico: aguardando (com o prazo) ou expirada
  // sem o paciente ter escolhido cancelar/remarcar. Abre o detalhe da consulta.
  for (const e of d.esperas ?? []) {
    const ts = Date.parse(e.expiraEm);
    if (!Number.isFinite(ts)) continue;
    const expirada = e.status === "expirada" || ts <= agora;
    itens.push({
      chave: `espera-${e.consultaId}`,
      categoria: "espera_medico",
      tom: expirada ? "critico" : "atencao",
      titulo: `Paciente esperando médico · ${e.paciente}`,
      detalhe: [e.medico, e.especialidade, expirada ? `prazo venceu ${mesmoDia(ts, agora) ? "às" : "em"} ${horaComDia(ts, agora)}` : `médico tem até ${horaComDia(ts, agora)}`].filter(Boolean).join(" · "),
      chips: [expirada ? { rotulo: "Expirada · sem escolha", tom: "critico" as const } : { rotulo: "Aguardando médico", tom: "atencao" as const }],
      ts,
      destino: `admin-agendamentos?consulta=${encodeURIComponent(e.consultaId)}`,
    });
  }

  // Pedidos de renovação pendentes há mais de 24 h: um item só, com a contagem.
  // Sem paciente, remédio nem médico (LGPD): o servidor só manda ids.
  const rn = d.renovacoes;
  if (rn && rn.total > 0) {
    const ts = rn.maisAntigoEm ? Date.parse(rn.maisAntigoEm) : NaN;
    itens.push({
      chave: "renovacoes-pendentes",
      categoria: "renovacao",
      tom: "atencao",
      titulo: rn.total === 1 ? "1 renovação pendente há mais de 24 h" : `${rn.total} renovações pendentes há mais de 24 h`,
      detalhe: "Pedidos de renovação de receita sem resposta do médico",
      chips: [{ rotulo: `${rn.total} pendente${rn.total === 1 ? "" : "s"}`, tom: "atencao" }],
      ...(Number.isFinite(ts) ? { ts } : {}),
      destino: null,
    });
  }

  // Toque não atendido (recusou ou 3 tentativas expiradas): quem não atendeu e a hora.
  // Abre o detalhe da consulta (o admin não entra na sala).
  for (const c of d.naoAtendidas ?? []) {
    const ts = Date.parse(c.dataInicio);
    if (!Number.isFinite(ts) || !c.quem.length) continue;
    // "paciente não atendeu às 15:12; médico recusou às 15:03"
    const quem = c.quem
      .map((q) => `${q.papel === "medico" ? "médico" : "paciente"} ${q.motivo === "recusada" ? "recusou" : "não atendeu"} às ${hora(Date.parse(q.em))}`)
      .join("; ");
    itens.push({
      chave: `nao-atendida-${c.consultaId}`,
      categoria: "nao_atendida",
      tom: "atencao",
      titulo: `Chamada não atendida · ${c.paciente}`,
      detalhe: [c.medico, c.especialidade, `${rotuloDia(ts, agora)} ${hora(ts)}`, quem].filter(Boolean).join(" · "),
      chips: c.quem.map((q) => ({
        rotulo: `${q.papel === "medico" ? "Médico" : "Paciente"} ${q.motivo === "recusada" ? "recusou" : "não atendeu"}`,
        tom: "atencao" as const,
      })),
      ts,
      destino: `admin-agendamentos?consulta=${encodeURIComponent(c.consultaId)}`,
    });
  }

  // Paciente esperando na sala enquanto o médico não concluiu a evolução da
  // consulta anterior (a trava do §5 segura o próximo atendimento). Abre a consulta.
  for (const c of d.evolucaoPendente ?? []) {
    const ts = Date.parse(c.dataInicio);
    if (!Number.isFinite(ts) || !c.pendentes.length) continue;
    const desde = c.esperandoDesde ? Date.parse(c.esperandoDesde) : NaN;
    const pend = c.pendentes.map((p) => `evolução de ${p.paciente} (${rotuloDia(Date.parse(p.dataInicio), agora)} ${hora(Date.parse(p.dataInicio))}) em rascunho`).join("; ");
    itens.push({
      chave: `evolucao-pendente-${c.consultaId}`,
      categoria: "evolucao_pendente",
      tom: "critico",
      titulo: `Paciente esperando · ${c.paciente}`,
      detalhe: [c.medico, c.especialidade, `${rotuloDia(ts, agora)} ${hora(ts)}`, Number.isFinite(desde) ? `na sala desde ${hora(desde)}` : "", pend].filter(Boolean).join(" · "),
      chips: [
        { rotulo: "Paciente na sala", tom: "atencao" },
        { rotulo: c.pendentes.length > 1 ? `${c.pendentes.length} evoluções pendentes` : "Evolução pendente", tom: "critico" },
      ],
      ts: Number.isFinite(desde) ? desde : ts,
      destino: `admin-agendamentos?consulta=${encodeURIComponent(c.consultaId)}`,
    });
  }

  for (const m of d.medicos) {
    if (m.status !== "pendente") continue;
    itens.push({
      chave: `medico-${m.id}`,
      categoria: "validacao",
      tom: "atencao",
      titulo: m.nome,
      detalhe: [m.especialidade, m.crm ? `CRM ${m.crm}` : ""].filter(Boolean).join(" · "),
      chips: [{ rotulo: "Em validação", tom: "atencao" }],
      destino: `admin-medicos?aba=validacao&medico=${encodeURIComponent(m.id)}`,
      ref: { tipo: "medico", id: m.id },
    });
  }

  for (const r of d.reembolsos ?? []) {
    if (r.status !== "em_analise") continue;
    const c = r.consulta;
    const ts = Date.parse(r.criadoEm);
    itens.push({
      chave: `reembolso-${r.id}`,
      categoria: "reembolso",
      tom: "atencao",
      titulo: `Reembolso · ${c?.paciente ?? "Paciente"}`,
      detalhe: [c?.medico, c ? `consulta ${rotuloDia(Date.parse(c.dataInicio), agora).toLowerCase()} ${hora(Date.parse(c.dataInicio))}` : "", brl(r.valorCentavos)]
        .filter(Boolean)
        .join(" · "),
      chips: [estadoReembolso(r.status)],
      ts: Number.isFinite(ts) ? ts : undefined,
      destino: "admin-agendamentos?aba=reembolsos",
      ref: { tipo: "reembolso", id: r.id },
    });
  }

  for (const r of d.repasses ?? []) {
    if (r.status !== "fechado") continue;
    const ts = r.fechadoEm ? Date.parse(r.fechadoEm) : NaN;
    itens.push({
      chave: `repasse-${r.id}`,
      categoria: "repasse",
      tom: "dinheiro",
      titulo: `Repasse · ${r.medico}`,
      detalhe: `${competenciaCurta(r.competencia, agora)} · ${brl(r.liquidoCentavos)} · ${r.itens} ${r.itens === 1 ? "consulta" : "consultas"}`,
      chips: [estadoRepasse(r.status)],
      ts: Number.isFinite(ts) ? ts : undefined,
      destino: `admin-repasses?repasse=${encodeURIComponent(r.id)}`,
    });
  }

  for (const t of d.tickets) {
    if (t.status === "resolvido") continue;
    const e = estadoChamado(t.status);
    itens.push({
      chave: `chamado-${t.id}`,
      categoria: "chamado",
      tom: e.tom,
      titulo: t.assunto || "Chamado sem assunto",
      detalhe: [t.usuario, t.perfil === "medico" ? "médico" : "paciente", t.data].filter(Boolean).join(" · "),
      chips: [e],
      destino: `suporte?chamado=${encodeURIComponent(t.id)}`,
      ref: { tipo: "chamado", id: t.id },
    });
  }

  for (const l of d.auditLogs) {
    if (l.severidade !== "critical" || agora - l.ts > DIA || l.ts > agora + MIN) continue;
    // Registro de decisão JÁ tomada (aprovar, suspender, anonimizar…) ou de
    // consulta feita ao cofre não espera decisão nenhuma: fica na Auditoria,
    // não na fila. Sem isto o card "Médico aprovado" grudava por 24 h.
    if (DECISAO_JA_TOMADA.has(l.acao)) continue;
    itens.push({
      chave: `audit-${l.id}`,
      categoria: "sistema",
      tom: "critico",
      titulo: humanizar(l.acao),
      detalhe: [l.usuario, l.entidade].filter(Boolean).join(" · "),
      chips: [{ rotulo: "Crítico", tom: "critico" }],
      ts: l.ts,
      destino: `auditoria?evento=${encodeURIComponent(l.id)}`,
    });
  }

  // Urgência primeiro; dentro do mesmo tom, o mais antigo primeiro (quem espera há mais tempo).
  return itens.sort(
    (a, b) => pesoTom(a.tom) - pesoTom(b.tom) || (a.ts ?? Infinity) - (b.ts ?? Infinity) || a.titulo.localeCompare(b.titulo, "pt-BR"),
  );
}

export function contarPorCategoria(itens: ItemFila[]): Record<CategoriaFila, number> {
  const out: Record<CategoriaFila, number> = { validacao: 0, espera_medico: 0, evolucao_pendente: 0, nao_atendida: 0, desfecho: 0, renovacao: 0, reembolso: 0, repasse: 0, chamado: 0, sistema: 0 };
  for (const i of itens) out[i.categoria]++;
  return out;
}
