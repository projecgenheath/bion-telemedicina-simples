import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ACAO_ACEITE_TELECONSULTA_LINK, finalidadeTeleconsultaLink, VERSAO_TELECONSULTA_LINK } from "@/lib/acesso-paciente-link";
import { validarAceiteTermos } from "@/lib/aceite-termos";
import { aceitePendenteDoLink, type ContextoConsulta } from "@/lib/server/acesso-paciente-link";
import { gravarAceiteAtualizacao } from "@/lib/server/aceite-termos";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { corpoObjeto, lerCorpoJson } from "@/lib/server/http";
import { obterIp } from "@/lib/server/rate-limit";

/**
 * Carimba termos + privacidade vigentes (mesmas linhas de Consentimento do
 * app) e o aceite de teleconsulta desta consulta. Vale para o link e para o
 * portal por CPF: aceitar em um conta no outro. Marketing nunca é aceito aqui.
 */
export async function aceitarTeleconsulta(req: NextRequest, s: ContextoConsulta, origem: "link" | "portal"): Promise<Response> {
  const corpo = corpoObjeto(await lerCorpoJson(req));
  const v = validarAceiteTermos("PACIENTE", corpo ? { ...corpo, marketing: undefined } : null);
  if (!v.ok) return NextResponse.json({ erro: v.erro }, { status: 400 });
  if (corpo?.versaoTeleconsulta !== VERSAO_TELECONSULTA_LINK) {
    return NextResponse.json({ erro: "O texto do aceite foi atualizado. Recarregue a página." }, { status: 400 });
  }
  await gravarAceiteAtualizacao(s.usuario, "PACIENTE", v.valor);
  if (await aceitePendenteDoLink(s)) {
    const usuario = usuarioSemNome(s.usuario);
    // Juntos: a prova do aceite (versão, data/hora e IP) não pode existir pela metade.
    await db.$transaction(async (tx) => {
      const linha = await tx.consentimento.create({
        data: {
          pacienteId: usuario.id,
          quem: usuario.id,
          perfil: "PACIENTE",
          finalidade: finalidadeTeleconsultaLink(s.consulta.id),
          documentos: 0,
          aceito: true,
        },
        select: { id: true, createdAt: true },
      });
      await tx.auditLog.create({
        data: {
          acao: ACAO_ACEITE_TELECONSULTA_LINK,
          categoria: "consentimento",
          usuarioId: usuario.id,
          usuarioNome: usuario.nome,
          role: usuario.role,
          entidade: "consulta",
          entidadeId: s.consulta.id,
          detalhes: `Aceite de teleconsulta pelo ${origem}: ${VERSAO_TELECONSULTA_LINK} (${linha.id}) em ${linha.createdAt.toISOString()} IP ${obterIp(req)}`,
        },
      });
    });
  }
  return NextResponse.json({ ok: true });
}
