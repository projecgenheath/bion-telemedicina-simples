import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirCaptadorAprovado } from "@/lib/server/captador-acesso";
import { resumoAcessoConsulta } from "@/lib/acesso-consulta";
import { respostaComHeadersAcesso } from "@/lib/server/acesso-consulta";
import { falha } from "@/lib/server/http";

function falhaSemCache(erro: unknown) {
  const res = falha(erro);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

/**
 * POST /api/captador/consultas/[id]/link/revogar
 * Só para consulta DESTE captador (captadorId === perfil.id). Revoga na hora o
 * link/QR Code atual e invalida as sessões abertas por ele.
 */
export async function POST(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { usuario, perfil } = await exigirCaptadorAprovado();
    const { id } = await context.params;

    const consulta = await db.consulta.findFirst({
      // agendadoPorUserId: a consulta que o paciente marcou direto recebe captadorId pela
      // carteira (PR 7), mas o captador nunca emite nem revoga o link dela.
      where: { id, captadorId: perfil.id, agendadoPorUserId: usuario.id },
      select: { id: true, acessoConsulta: { select: { id: true } } },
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
      await tx.sessaoPacienteCpf.deleteMany({ where: { consultaId: consulta.id } });
      return reg;
    });

    await registrarAudit(usuario, {
      acao: "CAPTADOR_LINK_REVOGADO",
      categoria: "consulta",
      entidade: "acesso_consulta",
      entidadeId: acessoId,
      detalhes: `Captador ${perfil.id} revogou link/QR Code da consulta ${consulta.id}`,
    });

    return respostaComHeadersAcesso({ acesso: resumoAcessoConsulta(atualizado) });
  } catch (erro) {
    return falhaSemCache(erro);
  }
}
