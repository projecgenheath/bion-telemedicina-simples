import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirUsuarioClinica, mascararCpfPacienteClinica } from "@/lib/server/clinica-acesso";
import { dateParaDiaIso } from "@/lib/server/bloqueio-agenda";
import { dataIsoClinica, fmtHoraClinica } from "@/lib/server/fuso";
import {
  podeConfirmarPagamentoExterno,
  serializarConsultaAdminClinica,
} from "@/lib/clinica-modulo";
import { falha, ok } from "@/lib/server/http";

/**
 * POST /api/clinica/consultas/[id]/confirmar-pagamento
 * Recepção confirma o pagamento externo (fora do app) e libera a sala
 * (pago: true, status: "confirmada").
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
      select: {
        id: true,
        status: true,
        cobranca: true,
        pago: true,
      },
    });
    if (!consulta) {
      return Response.json({ erro: "Consulta não encontrada." }, { status: 404 });
    }

    const veredito = podeConfirmarPagamentoExterno(consulta);
    if (!veredito.ok) {
      return Response.json({ erro: veredito.erro }, { status: veredito.statusHttp });
    }

    const atualizada = await db.consulta.update({
      where: { id: consulta.id },
      data: {
        pago: true,
        status: "confirmada",
        pagamentoConfirmadoEm: new Date(),
        pagamentoConfirmadoPorUserId: usuario.id,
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
      acao: "CLINICA_PAGAMENTO_CONFIRMADO",
      categoria: "consulta",
      entidade: "consulta",
      entidadeId: atualizada.id,
      detalhes: `Clínica ${clinica.id} confirmou pagamento externo da consulta ${atualizada.id}`,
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
