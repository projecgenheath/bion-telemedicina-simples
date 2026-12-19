import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirUsuarioClinica } from "@/lib/server/clinica-acesso";
import { diaParaDate, hojeSaoPaulo } from "@/lib/server/bloqueio-agenda";
import { STATUS_LIBERAM_HORARIO } from "@/lib/server/financeiro";
import { fmtHoraClinica, instanteNoFuso } from "@/lib/server/fuso";
import { normalizarGrade } from "@/lib/grade-semana";
import { calcularHorariosLivresDia, dataCalendarioValida } from "@/lib/clinica-modulo";
import { falha, ok } from "@/lib/server/http";

/**
 * GET /api/clinica/medicos/[medicoId]/horarios?data=YYYY-MM-DD
 * Calcula os horários livres reais do médico nessa data, respeitando grade,
 * pausas, bloqueios e consultas já existentes em QUALQUER clínica (agenda compartilhada).
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ medicoId: string }> },
) {
  try {
    const { clinica } = await exigirUsuarioClinica();
    const { medicoId } = await context.params;
    const dataIso = (req.nextUrl.searchParams.get("data") ?? "").trim();

    if (!dataCalendarioValida(dataIso)) {
      return Response.json({ erro: "Informe a data no formato AAAA-MM-DD." }, { status: 400 });
    }

    const vinculo = await db.clinicaMedico.findUnique({
      where: { clinicaId_medicoId: { clinicaId: clinica.id, medicoId } },
      include: {
        medico: {
          select: {
            status: true,
            perfilMedico: {
              select: {
                status: true,
                horariosDisponiveis: true,
                diasAtendimento: true,
                pausasSemanais: true,
              },
            },
          },
        },
      },
    });

    if (!vinculo || !vinculo.ativo || !vinculo.medico.perfilMedico) {
      return Response.json({ erro: "Médico não encontrado ou inativo nesta clínica." }, { status: 404 });
    }

    const [ano, mes, dia] = dataIso.split("-").map(Number);
    const inicioDia = instanteNoFuso(ano, mes, dia, 0, 0);
    const fimDia = instanteNoFuso(ano, mes, dia + 1, 0, 0);

    const [bloqueio, ocupadas] = await Promise.all([
      db.bloqueioAgenda.findUnique({
        where: { medicoId_dia: { medicoId, dia: diaParaDate(dataIso) } },
        select: { id: true },
      }),
      db.consulta.findMany({
        where: {
          medicoId,
          dataInicio: { gte: inicioDia, lt: fimDia },
          status: { notIn: STATUS_LIBERAM_HORARIO },
        },
        select: { dataInicio: true },
      }),
    ]);

    const agora = new Date();
    const perfil = vinculo.medico.perfilMedico;
    const horarios = calcularHorariosLivresDia({
      dataIso,
      grade: normalizarGrade(perfil.horariosDisponiveis),
      diasAtendimento: perfil.diasAtendimento,
      pausasSemanais: perfil.pausasSemanais,
      bloqueado: Boolean(bloqueio),
      ocupadosHhmm: ocupadas.map((c) => fmtHoraClinica(c.dataInicio)),
      hojeIso: hojeSaoPaulo(agora),
      horaAtualHhmm: fmtHoraClinica(agora),
    });

    return ok({
      medicoId,
      data: dataIso,
      bloqueado: Boolean(bloqueio),
      horarios,
    });
  } catch (erro) {
    return falha(erro);
  }
}
