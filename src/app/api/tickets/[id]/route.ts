import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { aplicarSideEffects, ticketWire } from "@/lib/server/dados";
import {ok, falha, lerCorpoJson, corpoObjeto, textoDoCorpo} from "@/lib/server/http";
import { validarResposta } from "@/components/bion/admin/suporte/chamados";

/** Resposta a chamado de suporte (apenas admin).
 *  Notificação ao autor do chamado e auditoria geradas PELO SERVIDOR. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const usuario = await exigirPapel("ADMIN");
    const { id } = await params;
    // B1: guarda de objeto/tipo antes de .trim().
    const bruto = corpoObjeto(await lerCorpoJson(req));
    if (!bruto) {
      return Response.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }
    const body = { resposta: textoDoCorpo(bruto.resposta) };
    // Auditoria admin 09/11: antes uma resposta vazia (ou só espaços)
    // fechava o chamado como "resolvido" com resposta "" e ainda avisava o
    // autor "Chamado respondido". Mesma regra da tela (validarResposta).
    const validacao = validarResposta(body.resposta ?? "");
    if (!validacao.ok) {
      return Response.json({ erro: validacao.erro, campo: "resposta" }, { status: 400 });
    }

    const ticket = await db.ticket.findUnique({
      where: { id },
      include: { usuario: { select: { nome: true } } },
    });
    if (!ticket) {
      return Response.json({ erro: "Chamado não encontrado." }, { status: 404 });
    }
    // A tela diz que a resposta enviada não pode ser alterada; o servidor
    // precisa garantir o mesmo. Sem esta guarda, uma segunda aba (ou um
    // PATCH repetido) sobrescrevia a resposta e notificava o autor de novo.
    if (ticket.status === "resolvido" || ticket.dataResposta) {
      return Response.json(
        { erro: "Este chamado já foi respondido e a resposta não pode ser alterada.", jaRespondido: true },
        { status: 409 },
      );
    }

    await db.ticket.update({
      where: { id },
      data: {
        status: "resolvido",
        resposta: body.resposta?.trim(),
        respondidoPor: "Suporte BION",
        dataResposta: new Date(),
      },
    });

    // Contrato delta (auditoria FASE 2): devolve APENAS o chamado atualizado
    // + efeitos — a lista do admin não recarrega o app inteiro.
    const efeitos = await aplicarSideEffects(
      usuario,
      [
        {
          tipo: "suporte",
          titulo: "Chamado respondido",
          texto: `Seu chamado "${ticket.assunto}" foi respondido pela equipe de suporte.`,
          usuarioId: ticket.usuarioId,
        },
      ],
      {
        acao: "TICKET_RESPONDIDO",
        categoria: "suporte",
        entidade: "ticket",
        entidadeId: id,
        detalhes: `Chamado "${ticket.assunto}" respondido`,
      },
    );

    const atualizado = await db.ticket.findUnique({
      where: { id },
      include: { usuario: { select: { nome: true } } },
    });

    return ok({ ...(atualizado ? { ticket: ticketWire(atualizado) } : {}), ...efeitos });
  } catch (erro) {
    return falha(erro);
  }
}
