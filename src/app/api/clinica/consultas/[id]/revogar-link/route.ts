import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirUsuarioClinica } from "@/lib/server/clinica-acesso";
import { resumoAcessoConsulta } from "@/lib/acesso-consulta";
import { respostaComHeadersAcesso } from "@/lib/server/acesso-consulta";
import { falha } from "@/lib/server/http";

/**
 * POST /api/clinica/consultas/[id]/revogar-link
 * Revoga imediatamente o link/QR Code atual e invalida todas as SessaoPacienteLink.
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
        acessoConsulta: { select: { id: true } },
      },
    });
    if (!consulta) {
      return respostaComHeadersAcesso({ erro: "Consulta não encontrada." }, 404);
    }
    if (!consulta.acessoConsulta) {
      return respostaComHeadersAcesso({ erro: "Esta consulta não possui link ativo." }, 404);
    }

    const acessoId = consulta.acessoConsulta.id;
    const atualizado = await db.$transaction(async (tx) => {
      const reg = await tx.acessoConsulta.update({
        where: { id: acessoId },
        data: { revogadoEm: new Date() },
      });
      await tx.sessaoPacienteLink.deleteMany({ where: { acessoId } });
      return reg;
    });

    await registrarAudit(usuario, {
      acao: "CLINICA_LINK_REVOGADO",
      categoria: "consulta",
      entidade: "acesso_consulta",
      entidadeId: acessoId,
      detalhes: `Clínica ${clinica.id} revogou link/QR Code da consulta ${consulta.id}`,
    });

    return respostaComHeadersAcesso({
      acesso: resumoAcessoConsulta(atualizado),
    });
  } catch (erro) {
    return falha(erro);
  }
}
