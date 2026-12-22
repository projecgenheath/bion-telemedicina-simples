import { db } from "@/lib/db";
import { exigirCaptadorAprovado } from "@/lib/server/captador-acesso";
import { falha } from "@/lib/server/http";
import { respostaComHeadersAcesso } from "@/lib/server/acesso-consulta";
import {
  dateParaDiaIso,
  diaParaDate,
  hojeSaoPaulo,
  slotVedado,
  somarDiasIso,
} from "@/lib/server/bloqueio-agenda";
import { STATUS_LIBERAM_HORARIO } from "@/lib/server/financeiro";
import { instanteNoFuso } from "@/lib/server/fuso";
import { medicoPodeAtender } from "@/lib/anonimizar-medico-logica";
import { normalizarDiasAtendimento, normalizarPausasSemanais } from "@/lib/dias-atendimento";
import { horariosDoDia, normalizarGrade, gradeTotalmenteVazia, diaSemanaDeIso } from "@/lib/grade-semana";
import { HORIZONTE_AGENDA_CAPTADOR_DIAS } from "@/lib/captador-agendamento";

const HORAS_PADRAO = ["09:00", "10:00", "11:00", "14:00", "15:00", "16:00"];

/**
 * GET /api/captador/medicos — médicos ATIVOS da plataforma disponíveis para o
 * captador aprovado agendar, com especialidade, valor e dias/horários livres
 * (hoje até hoje + 14 dias, São Paulo). Só dados públicos do médico: nada de
 * e-mail, telefone, documentos ou dados bancários.
 */
export async function GET() {
  try {
    await exigirCaptadorAprovado();

    const hoje = hojeSaoPaulo();
    const ate = somarDiasIso(hoje, HORIZONTE_AGENDA_CAPTADOR_DIAS - 1);
    const agora = new Date();
    const [a0, m0, d0] = hoje.split("-").map(Number);
    const [a1, m1, d1] = somarDiasIso(ate, 1).split("-").map(Number);
    const inicioJanela = instanteNoFuso(a0, m0, d0, 0, 0);
    const fimJanela = instanteNoFuso(a1, m1, d1, 0, 0);

    const perfis = await db.perfilMedico.findMany({
      where: {
        status: "ativo",
        user: { role: "MEDICO", status: "ativo" },
      },
      orderBy: { user: { nome: "asc" } },
      take: 200,
      select: {
        userId: true,
        crm: true,
        especialidade: true,
        valor: true,
        status: true,
        horariosDisponiveis: true,
        diasAtendimento: true,
        pausasSemanais: true,
        user: { select: { id: true, nome: true, status: true, email: true } },
      },
    });
    const ativos = perfis.filter((p) =>
      medicoPodeAtender({ userStatus: p.user.status, perfilStatus: p.status, email: p.user.email }),
    );
    const ids = ativos.map((p) => p.userId);

    const [bloqueios, ocupadas, reservas] = ids.length
      ? await Promise.all([
          db.bloqueioAgenda.findMany({
            where: { medicoId: { in: ids }, dia: { gte: diaParaDate(hoje), lte: diaParaDate(ate) } },
            select: { medicoId: true, dia: true },
          }),
          db.consulta.findMany({
            where: {
              medicoId: { in: ids },
              dataInicio: { gte: new Date(inicioJanela.getTime() - 30 * 60_000), lt: new Date(fimJanela.getTime() + 30 * 60_000) },
              status: { notIn: STATUS_LIBERAM_HORARIO },
            },
            select: { medicoId: true, dataInicio: true },
          }),
          db.remarcacaoPendente.findMany({
            where: {
              status: "pendente",
              expiraEm: { gt: agora },
              novaData: { gte: new Date(inicioJanela.getTime() - 30 * 60_000), lt: new Date(fimJanela.getTime() + 30 * 60_000) },
              consulta: { medicoId: { in: ids } },
            },
            select: { novaData: true, consulta: { select: { medicoId: true } } },
          }),
        ])
      : [[], [], []];

    const bloqueadosPor = new Map<string, Set<string>>();
    for (const b of bloqueios) {
      const s = bloqueadosPor.get(b.medicoId) ?? new Set<string>();
      s.add(dateParaDiaIso(b.dia));
      bloqueadosPor.set(b.medicoId, s);
    }
    const ocupadosPor = new Map<string, number[]>();
    const addOcupado = (medicoId: string, d: Date) => {
      const arr = ocupadosPor.get(medicoId) ?? [];
      arr.push(d.getTime());
      ocupadosPor.set(medicoId, arr);
    };
    for (const c of ocupadas) addOcupado(c.medicoId, c.dataInicio);
    for (const r of reservas) addOcupado(r.consulta.medicoId, r.novaData);

    const medicos = ativos.map((p) => {
      const grade = normalizarGrade(p.horariosDisponiveis);
      const semGrade = gradeTotalmenteVazia(grade);
      const diasAtendimento = normalizarDiasAtendimento(p.diasAtendimento);
      const pausas = normalizarPausasSemanais(p.pausasSemanais);
      const bloqueados = bloqueadosPor.get(p.userId) ?? new Set<string>();
      const ocupados = ocupadosPor.get(p.userId) ?? [];
      const janelaMs = 30 * 60_000;

      const agenda: { data: string; horarios: string[] }[] = [];
      for (let i = 0; i < HORIZONTE_AGENDA_CAPTADOR_DIAS; i++) {
        const dataIso = somarDiasIso(hoje, i);
        if (bloqueados.has(dataIso)) continue;
        const diaSemana = diaSemanaDeIso(dataIso);
        if (diasAtendimento.length > 0 && !diasAtendimento.includes(diaSemana)) continue;
        const base = semGrade ? HORAS_PADRAO : horariosDoDia(grade, diaSemana);
        const [ano, mes, dia] = dataIso.split("-").map(Number);
        const horarios = [...new Set(base)]
          .filter((h) => {
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h) || slotVedado(h)) return false;
            if (pausas.some((pa) => pa.dia === diaSemana && h >= pa.inicio && h < pa.fim)) return false;
            const [hh, mm] = h.split(":").map(Number);
            const ts = instanteNoFuso(ano, mes, dia, hh, mm).getTime();
            if (ts <= agora.getTime()) return false;
            return !ocupados.some((o) => Math.abs(o - ts) < janelaMs);
          })
          .sort();
        if (horarios.length) agenda.push({ data: dataIso, horarios });
      }

      return {
        id: p.userId,
        nome: p.user.nome,
        crm: p.crm,
        especialidade: p.especialidade,
        valorCentavos: Math.round((p.valor ?? 0) * 100),
        agenda,
      };
    });

    return respostaComHeadersAcesso({ medicos, hoje });
  } catch (erro) {
    const res = falha(erro);
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
}
