import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirUsuarioClinica } from "@/lib/server/clinica-acesso";
import { dataIsoClinica, fmtHoraClinica } from "@/lib/server/fuso";
import {
  calcularExpiracaoAcesso,
  montarComprovanteConsulta,
  montarUrlAcessoConsulta,
  resumoAcessoConsulta,
} from "@/lib/acesso-consulta";
import {
  gerarQrCodeDataUrl,
  gerarTokenAcessoOpaco,
  hashTokenAcesso,
  origemPublicaAcesso,
  respostaComHeadersAcesso,
} from "@/lib/server/acesso-consulta";
import { falha } from "@/lib/server/http";

/**
 * POST /api/clinica/consultas/[id]/reemitir-link
 * Gera novo token opaco (revogando o anterior), limpa tentativas/bloqueio,
 * renova expiração curta (15 dias), invalida todas as SessaoPacienteLink
 * e devolve novo comprovante com headers no-store / no-referrer / noindex.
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
        dataInicio: true,
        medico: {
          select: {
            nome: true,
            perfilMedico: { select: { crm: true } },
          },
        },
        pacienteClinica: { select: { nome: true } },
        paciente: { select: { nome: true } },
      },
    });

    if (!consulta) {
      return respostaComHeadersAcesso({ erro: "Consulta não encontrada." }, 404);
    }
    if (consulta.status === "cancelada") {
      return respostaComHeadersAcesso(
        { erro: "Não é possível emitir QR Code para consulta cancelada." },
        409,
      );
    }

    const tokenAcesso = gerarTokenAcessoOpaco();
    const tokenHash = hashTokenAcesso(tokenAcesso);
    const expiraEm = calcularExpiracaoAcesso(consulta.dataInicio);

    const acesso = await db.$transaction(async (tx) => {
      const reg = await tx.acessoConsulta.upsert({
        where: { consultaId: consulta.id },
        create: {
          consultaId: consulta.id,
          tokenHash,
          expiraEm,
          revogadoEm: null,
          tentativasFalhas: 0,
          bloqueadoAte: null,
          reemitidoPorUserId: usuario.id,
        },
        update: {
          tokenHash,
          expiraEm,
          revogadoEm: null,
          tentativasFalhas: 0,
          bloqueadoAte: null,
          reemitidoPorUserId: usuario.id,
        },
      });
      await tx.sessaoPacienteLink.deleteMany({ where: { acessoId: reg.id } });
      return reg;
    });

    await registrarAudit(usuario, {
      acao: "CLINICA_LINK_REEMITIDO",
      categoria: "consulta",
      entidade: "acesso_consulta",
      entidadeId: acesso.id,
      detalhes: `Clínica ${clinica.id} reemitiu link/QR Code da consulta ${consulta.id} (sessões anteriores invalidadas)`,
    });

    const linkAcesso = montarUrlAcessoConsulta(tokenAcesso, origemPublicaAcesso());
    const qrCodeDataUrl = await gerarQrCodeDataUrl(linkAcesso);
    const comprovante = montarComprovanteConsulta({
      consultaId: consulta.id,
      clinicaNome: clinica.nome,
      medicoNome: consulta.medico.nome,
      medicoCrm: consulta.medico.perfilMedico?.crm ?? "",
      data: dataIsoClinica(consulta.dataInicio),
      horario: fmtHoraClinica(consulta.dataInicio),
      pacienteNome: consulta.pacienteClinica?.nome ?? consulta.paciente.nome,
      linkAcesso,
      qrCodeDataUrl,
      expiraEm: acesso.expiraEm,
    });

    return respostaComHeadersAcesso({
      acesso: resumoAcessoConsulta(acesso),
      comprovante,
    });
  } catch (erro) {
    return falha(erro);
  }
}
