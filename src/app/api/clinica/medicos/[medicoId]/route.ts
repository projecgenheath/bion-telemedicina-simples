import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirUsuarioClinica } from "@/lib/server/clinica-acesso";
import { falha, lerCorpoJson, ok } from "@/lib/server/http";
import { serializarGrade } from "@/lib/grade-semana";
import { validarAtualizacaoMedicoClinica } from "@/lib/clinica-modulo";

/**
 * PATCH /api/clinica/medicos/[medicoId] — atualiza ativo, valorCentavos e/ou
 * agenda semanal do médico vinculado à clínica.
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ medicoId: string }> },
) {
  try {
    const { usuario, clinica } = await exigirUsuarioClinica();
    const { medicoId } = await context.params;
    const bruto = await lerCorpoJson(req);
    const validado = validarAtualizacaoMedicoClinica(bruto);
    if (!validado.ok) {
      return Response.json({ erro: validado.erro, campo: validado.campo }, { status: 400 });
    }
    const d = validado.dados;

    const vinculo = await db.clinicaMedico.findUnique({
      where: { clinicaId_medicoId: { clinicaId: clinica.id, medicoId } },
    });
    if (!vinculo) {
      return Response.json({ erro: "Médico não vinculado à sua clínica." }, { status: 404 });
    }

    await db.$transaction(async (tx) => {
      if (d.ativo !== undefined || d.valorCentavos !== undefined) {
        await tx.clinicaMedico.update({
          where: { id: vinculo.id },
          data: {
            ...(d.ativo !== undefined ? { ativo: d.ativo } : {}),
            ...(d.valorCentavos !== undefined ? { valorCentavos: d.valorCentavos } : {}),
          },
        });
      }
      if (d.diasAtendimento !== undefined || d.grade !== undefined || d.pausasSemanais !== undefined) {
        await tx.perfilMedico.update({
          where: { userId: medicoId },
          data: {
            ...(d.diasAtendimento !== undefined ? { diasAtendimento: JSON.stringify(d.diasAtendimento) } : {}),
            ...(d.grade !== undefined ? { horariosDisponiveis: serializarGrade(d.grade) } : {}),
            ...(d.pausasSemanais !== undefined ? { pausasSemanais: JSON.stringify(d.pausasSemanais) } : {}),
          },
        });
      }
    });

    await registrarAudit(usuario, {
      acao: "CLINICA_MEDICO_ATUALIZADO",
      categoria: "usuario",
      entidade: "clinica_medico",
      entidadeId: vinculo.id,
      detalhes: `Clínica ${clinica.id} atualizou configurações/agenda do médico ${medicoId}`,
    });

    return ok({ ok: true });
  } catch (erro) {
    return falha(erro);
  }
}
