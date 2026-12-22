import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirCaptadorAprovado } from "@/lib/server/captador-acesso";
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
import { serializarConsultaCaptador, type LinhaConsultaCaptador } from "@/lib/captador-agendamento";
import { SELECT_CONSULTA_CAPTADOR } from "@/lib/server/captador-consultas-select";

function falhaSemCache(erro: unknown) {
  const res = falha(erro);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

/**
 * POST /api/captador/consultas/[id]/link/reemitir
 * Só para consulta DESTE captador (captadorId === perfil.id). Gera novo token
 * opaco (revogando o anterior), limpa tentativas/bloqueio, renova a expiração
 * curta (15 dias), invalida as sessões do link anteriores e devolve o novo
 * comprovante/QR Code UMA única vez, com headers no-store / no-referrer / noindex.
 */
export async function POST(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { usuario, perfil } = await exigirCaptadorAprovado();
    const { id } = await context.params;

    const consulta = await db.consulta.findFirst({
      // agendadoPorUserId: a consulta que o paciente marcou direto recebe captadorId pela
      // carteira (PR 7), mas o captador nunca emite nem revoga o link dela.
      where: { id, captadorId: perfil.id, agendadoPorUserId: usuario.id },
      select: {
        id: true,
        status: true,
        dataInicio: true,
        medico: { select: { nome: true, perfilMedico: { select: { crm: true } } } },
        pacienteSemConta: { select: { nomeCompleto: true } },
      },
    });
    if (!consulta) {
      return respostaComHeadersAcesso({ erro: "Consulta não encontrada." }, 404);
    }
    if (consulta.status === "cancelada") {
      return respostaComHeadersAcesso({ erro: "Não é possível emitir QR Code para consulta cancelada." }, 409);
    }

    const tokenAcesso = gerarTokenAcessoOpaco();
    const tokenHash = hashTokenAcesso(tokenAcesso);
    const expiraEm = calcularExpiracaoAcesso(consulta.dataInicio);

    const acesso = await db.$transaction(async (tx) => {
      const reg = await tx.acessoConsulta.upsert({
        where: { consultaId: consulta.id },
        create: { consultaId: consulta.id, tokenHash, expiraEm, reemitidoPorUserId: usuario.id },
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
      await tx.sessaoPacienteCpf.deleteMany({ where: { consultaId: consulta.id } });
      return reg;
    });

    await registrarAudit(usuario, {
      acao: "CAPTADOR_LINK_REEMITIDO",
      categoria: "consulta",
      entidade: "acesso_consulta",
      entidadeId: acesso.id,
      detalhes: `Captador ${perfil.id} reemitiu link/QR Code da consulta ${consulta.id} (sessões anteriores invalidadas)`,
    });

    const linha = (await db.consulta.findUniqueOrThrow({
      where: { id: consulta.id },
      select: SELECT_CONSULTA_CAPTADOR,
    })) as unknown as LinhaConsultaCaptador;
    const dto = serializarConsultaCaptador(linha);

    const linkAcesso = montarUrlAcessoConsulta(tokenAcesso, origemPublicaAcesso());
    const qrCodeDataUrl = await gerarQrCodeDataUrl(linkAcesso);
    const comprovante = montarComprovanteConsulta({
      consultaId: consulta.id,
      clinicaNome: `Agendado por ${perfil.nomeExibicao}`,
      medicoNome: consulta.medico.nome,
      medicoCrm: consulta.medico.perfilMedico?.crm ?? "",
      data: dto.data,
      horario: dto.horario,
      pacienteNome: consulta.pacienteSemConta?.nomeCompleto ?? "Paciente",
      linkAcesso,
      qrCodeDataUrl,
      expiraEm: acesso.expiraEm,
    });

    return respostaComHeadersAcesso({ consulta: dto, comprovante, acesso: resumoAcessoConsulta(acesso) });
  } catch (erro) {
    return falhaSemCache(erro);
  }
}
