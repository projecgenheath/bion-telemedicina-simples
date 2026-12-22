import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel, registrarAudit } from "@/lib/server/auth";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { corpoObjeto, falha, lerCorpoJson } from "@/lib/server/http";
import { mascararCpfCaptador } from "@/lib/server/captador-acesso";
import { proximoStatusAdminCaptador } from "@/lib/captadores-validacao";

/**
 * PATCH /api/admin/captadores/[id] — aprova, rejeita, suspende ou reativa um captador.
 * Corpo: { acao: "aprovar" | "rejeitar" | "suspender" | "reativar", motivo?: string }
 */
export async function PATCH(
  req: NextRequest,
  contexto: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await exigirPapel("ADMIN");
    const { id } = await contexto.params;
    const idLimpo = (id ?? "").trim();
    if (!idLimpo) {
      return NextResponse.json({ erro: "Identificador do captador inválido." }, { status: 400 });
    }

    const bruto = corpoObjeto(await lerCorpoJson(req));
    if (!bruto) {
      return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }

    const atual = await db.perfilCaptador.findUnique({
      where: { id: idLimpo },
      select: {
        id: true,
        usuarioId: true,
        status: true,
        slug: true,
      },
    });
    if (!atual) {
      return NextResponse.json({ erro: "Captador não encontrado." }, { status: 404 });
    }

    const transicao = proximoStatusAdminCaptador(atual.status, bruto.acao, bruto.motivo);
    if (!transicao.ok) {
      return NextResponse.json(
        { erro: transicao.erro, campo: transicao.campo },
        { status: 400 },
      );
    }

    const agora = new Date();
    const { novoStatus, motivoStatus } = transicao.valor;
    const acao = String(bruto.acao);

    const dadosUpdate =
      novoStatus === "aprovado"
        ? {
            status: novoStatus,
            motivoStatus: null,
            aprovadoPorId: admin.id,
            aprovadoEm: agora,
          }
        : novoStatus === "rejeitado"
          ? {
              status: novoStatus,
              motivoStatus,
              rejeitadoEm: agora,
            }
          : {
              status: novoStatus,
              motivoStatus,
              suspensoEm: agora,
            };

    const atualizado = await db.perfilCaptador.update({
      where: { id: atual.id },
      data: dadosUpdate,
      select: {
        id: true,
        usuarioId: true,
        status: true,
        slug: true,
        nomeExibicao: true,
        telefoneContato: true,
        cpfCifrado: true,
        tipoChavePix: true,
        chavePix: true,
        motivoStatus: true,
        aprovadoEm: true,
        rejeitadoEm: true,
        suspensoEm: true,
        criadoEm: true,
        atualizadoEm: true,
        usuario: {
          select: {
            id: true,
            nome: true,
            email: true,
          },
        },
        aprovadoPor: {
          select: {
            id: true,
            nome: true,
          },
        },
      },
    });

    await registrarAudit(usuarioSemNome(admin), {
      acao: `CAPTADOR_${acao.toUpperCase()}`,
      categoria: "admin",
      entidade: "perfil_captador",
      entidadeId: atualizado.id,
      detalhes: `Captador @${atualizado.slug}: ${atual.status} → ${novoStatus}${motivoStatus ? ` (motivo registrado)` : ""}`,
    });

    return NextResponse.json(
      {
        captador: {
          id: atualizado.id,
          usuarioId: atualizado.usuarioId,
          status: atualizado.status,
          slug: atualizado.slug,
          nomeExibicao: atualizado.nomeExibicao,
          email: atualizado.usuario.email,
          telefoneContato: atualizado.telefoneContato,
          cpfMascarado: mascararCpfCaptador(atualizado.usuarioId, atualizado.cpfCifrado),
          tipoChavePix: atualizado.tipoChavePix,
          chavePix: atualizado.chavePix,
          motivoStatus: atualizado.motivoStatus,
          aprovadoPor: atualizado.aprovadoPor
            ? { id: atualizado.aprovadoPor.id, nome: atualizado.aprovadoPor.nome }
            : null,
          aprovadoEm: atualizado.aprovadoEm,
          rejeitadoEm: atualizado.rejeitadoEm,
          suspensoEm: atualizado.suspensoEm,
          criadoEm: atualizado.criadoEm,
          atualizadoEm: atualizado.atualizadoEm,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (erro) {
    return falha(erro);
  }
}
