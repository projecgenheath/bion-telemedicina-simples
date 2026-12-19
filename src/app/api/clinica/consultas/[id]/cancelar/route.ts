import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirUsuarioClinica, mascararCpfPacienteClinica } from "@/lib/server/clinica-acesso";
import { dateParaDiaIso } from "@/lib/server/bloqueio-agenda";
import { dataIsoClinica, fmtHoraClinica } from "@/lib/server/fuso";
import { serializarConsultaAdminClinica } from "@/lib/clinica-modulo";
import { falha, ok } from "@/lib/server/http";

/**
 * POST /api/clinica/consultas/[id]/cancelar — cancela consulta da clínica
 * (se não estiver concluída/cancelada), liberando o horário na agenda do médico.
 */
export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { usuario, clinica } = await exigirUsuarioClinica();
    const { id } = await context.params;

    const consulta = await db.consulta.findFirst({
      where: { id, clinicaId: clinica.id },
      select: { id: true, status: true },
    });
    if (!consulta) {
      return Response.json({ erro: "Consulta não encontrada." }, { status: 404 });
    }
    if (consulta.status === "concluida") {
      return Response.json({ erro: "Não é possível cancelar uma consulta já concluída." }, { status: 409 });
    }
    if (consulta.status === "cancelada") {
      return Response.json({ erro: "Esta consulta já está cancelada." }, { status: 409 });
    }

    const atualizada = await db.consulta.update({
      where: { id: consulta.id },
      data: {
        status: "cancelada",
        motivoCancelamento: "Cancelada pela clínica",
      },
      select: {
        id: true,
        dataInicio: true,
        status: true,
        cobranca: true,
        pago: true,
        pagamentoConfirmadoEm: true,
        valor: true,
        especialidade: true,
        medico: {
          select: {
            id: true,
            nome: true,
            perfilMedico: { select: { crm: true, especialidade: true } },
          },
        },
        pacienteClinica: {
          select: { id: true, nome: true, cpfCifrado: true, dataNascimento: true },
        },
        paciente: { select: { nome: true } },
      },
    });

    await registrarAudit(usuario, {
      acao: "CLINICA_CONSULTA_CANCELADA",
      categoria: "consulta",
      entidade: "consulta",
      entidadeId: atualizada.id,
      detalhes: `Clínica ${clinica.id} cancelou consulta ${atualizada.id}`,
    });

    return ok({
      consulta: serializarConsultaAdminClinica({
        id: atualizada.id,
        data: dataIsoClinica(atualizada.dataInicio),
        horario: fmtHoraClinica(atualizada.dataInicio),
        dataInicio: atualizada.dataInicio,
        status: atualizada.status,
        cobranca: atualizada.cobranca,
        pago: atualizada.pago,
        pagamentoConfirmadoEm: atualizada.pagamentoConfirmadoEm,
        valorReais: atualizada.valor,
        medico: {
          id: atualizada.medico.id,
          nome: atualizada.medico.nome,
          crm: atualizada.medico.perfilMedico?.crm ?? "",
          especialidade: atualizada.medico.perfilMedico?.especialidade ?? atualizada.especialidade,
        },
        paciente: {
          id: atualizada.pacienteClinica?.id ?? null,
          nome: atualizada.pacienteClinica?.nome ?? atualizada.paciente.nome,
          cpfMascarado: atualizada.pacienteClinica
            ? mascararCpfPacienteClinica(clinica.id, atualizada.pacienteClinica.cpfCifrado)
            : "•••.•••.•••-••",
          dataNascimento: atualizada.pacienteClinica
            ? dateParaDiaIso(atualizada.pacienteClinica.dataNascimento)
            : null,
        },
      }),
    });
  } catch (erro) {
    return falha(erro);
  }
}
