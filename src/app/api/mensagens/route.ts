import { NextRequest, after } from "next/server";
import { db } from "@/lib/db";
import { exigirSessao } from "@/lib/server/auth";
import { aplicarSideEffects } from "@/lib/server/dados";
import { agendarPushNotificacao } from "@/lib/server/push-notificacao";
import {ok, falha, lerCorpoJson, textoDoCorpo} from "@/lib/server/http";
import { topicoMensagensUsuario } from "@/lib/server/usuario-canal";
import { limitarAsync, resposta429 } from "@/lib/server/rate-limit";
import { broadcastCanal } from "@/lib/supabase/broadcast";
import { idCuid, isErro } from "@/lib/server/validar";

/**
 * Mensageria assíncrona BION (paciente ↔ médico, e suporte BION).
 *
 * GET   — payload leve ({ mensagens }) para polling do cliente (~4s).
 *         Com ?desde=<ISO> devolve SOMENTE mensagens novas ou com recibo de
 *         leitura atualizado desde então (polling incremental — o cliente
 *         mescla por id; UpdatedAt do Mensagem move quando "lida" muda).
 * POST  — envia mensagem: { paraId, texto }. A notificação ao destinatário
 *         é gerada PELO SERVIDOR a partir do evento real.
 *         Contrato delta: devolve APENAS a mensagem criada.
 * PATCH — marca conversa como lida: { comUsuarioId } → contrato delta
 *         ({ mensagens } atualizadas), sem recarregar o estado inteiro.
 */

const MAX_TEXTO = 4000;

export async function GET(req: NextRequest) {
  try {
    const usuario = await exigirSessao();
    const desdeParam = req.nextUrl.searchParams.get("desde");
    const desde = desdeParam ? new Date(desdeParam) : null;
    const valido = desde !== null && !Number.isNaN(desde.getTime());
    const mensagens = await db.mensagem.findMany({
      where: valido
        ? {
            AND: [
              { OR: [{ deId: usuario.id }, { paraId: usuario.id }] },
              { OR: [{ createdAt: { gt: desde! } }, { updatedAt: { gt: desde! } }] },
            ],
          }
        : { OR: [{ deId: usuario.id }, { paraId: usuario.id }] },
      include: {
        de: { select: { nome: true } },
        para: { select: { nome: true } },
      },
      orderBy: { createdAt: "desc" },
      // M-16 da auditoria: SEMPRE com teto — antes, sem `desde` o GET devolvia
      // o histórico INTEIRO do usuário, crescente e sem limite. Pega as 200
      // mais recentes (desc) e devolve em ordem cronológica (asc).
      take: 200,
    });
    mensagens.reverse();
    return ok({
      mensagens: mensagens.map((m) => ({
        id: m.id,
        deId: m.deId,
        de: m.de.nome,
        paraId: m.paraId,
        para: m.para.nome,
        texto: m.texto,
        lida: m.lida,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (erro) {
    return falha(erro);
  }
}

export async function POST(req: NextRequest) {
  try {
    const usuario = await exigirSessao();
    // M9 (auditoria): teto por usuário — cada envio cria Mensagem, broadcast
    // e Notificacao persistida; chat é frequente, então 60/min (uso humano
    // intenso cabe; loop de spam, não).
    const teto = await limitarAsync(`mensagens:${usuario.id}`, 60, 60_000);
    if (!teto.permitido) return resposta429(teto.restanteSeg);
    const body = (await lerCorpoJson(req)) as {
      paraId?: string;
      texto?: string;
    };

    if (!body) {
      return Response.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }

    // B1: texto não-string (número/objeto) virava 500 em .trim().
    const texto = (textoDoCorpo(body.texto) ?? "").trim();
    const paraId = idCuid(body.paraId, "Destinatário");
    if (isErro(paraId) || !texto) {
      return Response.json({ erro: "Informe destinatário e mensagem." }, { status: 400 });
    }
    if (texto.length > MAX_TEXTO) {
      return Response.json(
        { erro: `Mensagem muito longa (máximo de ${MAX_TEXTO} caracteres).` },
        { status: 400 },
      );
    }

    const destinatario = await db.user.findUnique({
      where: { id: paraId },
      select: { id: true, nome: true, status: true, role: true },
    });
    if (!destinatario || destinatario.status !== "ativo") {
      return Response.json({ erro: "Destinatário não encontrado ou inativo." }, { status: 404 });
    }
    if (destinatario.id === usuario.id) {
      return Response.json(
        { erro: "Você não pode enviar uma mensagem para si mesmo." },
        { status: 400 },
      );
    }

    // HARDENING (V8): regra de relacionamento em TODOS os pares de papéis.
    //  - Paciente ↔ médico: exigem vínculo de consulta (paciente tem janela de
    //    30 dias após a consulta; o médico pode iniciar o contato profissional).
    //  - Paciente→paciente e médico→médico: bloqueados (o produto não oferece;
    //    IDs de médicos são públicos no diretório — sem a regra, qualquer um
    //    spammaria qualquer um).
    //  - Envolver ADMIN = suporte BION: permitido em ambos os sentidos.
    if (usuario.role !== "ADMIN" && destinatario.role !== "ADMIN") {
      if (usuario.role === destinatario.role) {
        return Response.json(
          { erro: "Esta conversa não é permitida na plataforma. Use o Suporte BION quando precisar." },
          { status: 403 },
        );
      }
      const pacienteId = usuario.role === "PACIENTE" ? usuario.id : destinatario.id;
      const medicoId = usuario.role === "MEDICO" ? usuario.id : destinatario.id;
      const consulta = await db.consulta.findFirst({
        where: { pacienteId, medicoId, status: { not: "cancelada" } },
        orderBy: { dataInicio: "desc" },
      });
      if (!consulta) {
        return Response.json(
          { erro: "Você pode enviar mensagens apenas a pacientes/médicos com quem tem consultas." },
          { status: 403 },
        );
      }
      if (usuario.role === "PACIENTE") {
        const janelaDias = 30;
        const limite = consulta.dataInicio.getTime() + janelaDias * 86_400_000;
        if (Date.now() > limite) {
          return Response.json(
            {
              erro: `A conversa com ${destinatario.nome} se encerrou 30 dias após a consulta. Para novos assuntos, agende outra consulta.`,
            },
            { status: 403 },
          );
        }
      }
    }

    const msg = await db.mensagem.create({
      data: { deId: usuario.id, paraId: destinatario.id, texto },
      include: {
        de: { select: { nome: true } },
        para: { select: { nome: true } },
      },
    });

    // Realtime: avisa destinatário e remetente (outros devices)
    const payloadRt = {
      id: msg.id,
      deId: msg.deId,
      de: msg.de.nome,
      paraId: msg.paraId,
      para: msg.para.nome,
      texto: msg.texto,
      lida: msg.lida,
      createdAt: msg.createdAt.toISOString(),
    };
    const destinoId = destinatario.id;
    const remetenteId = usuario.id;
    after(() =>
      Promise.all([
        broadcastCanal(topicoMensagensUsuario(destinoId), "nova_mensagem", payloadRt, { privado: true }),
        broadcastCanal(topicoMensagensUsuario(remetenteId), "nova_mensagem", payloadRt, { privado: true }),
      ]),
    );


    // Notificação gerada pelo SERVIDOR a partir do evento real (o cliente
    // não define destinatário/título/conteúdo de notificações).
    const recorte = texto.trim().slice(0, 80);
    const efeitos = await aplicarSideEffects(
      usuario,
      [
        {
          tipo: "mensagem",
          titulo: `Nova mensagem de ${usuario.nome || "BION"}`,
          texto: recorte.length < texto.trim().length ? `${recorte}…` : recorte,
          usuarioId: destinatario.id,
        },
      ],
      undefined,
    );

    // Item 12: mensagem nova PARA O MÉDICO também vira Web Push. O título
    // do push é genérico ("Nova mensagem") — o da notificação interna traz
    // o nome do remetente, que não vai para a tela de bloqueio.
    if (destinatario.role === "MEDICO") {
      agendarPushNotificacao(destinatario.id, "Nova mensagem", "/medico?painel=pacientes");
    }

    // Contrato delta: devolve APENAS a mensagem criada (+ efeitos colaterais
    // criados, quando visíveis ao próprio usuário).
    return ok({
      mensagem: {
        id: msg.id,
        deId: msg.deId,
        de: msg.de.nome,
        paraId: msg.paraId,
        para: msg.para.nome,
        texto: msg.texto,
        lida: msg.lida,
        createdAt: msg.createdAt.toISOString(),
      },
      ...(efeitos.notificacoes.length ? { notificacoes: efeitos.notificacoes } : {}),
      ...(efeitos.audit ? { audit: efeitos.audit } : {}),
    });
  } catch (erro) {
    return falha(erro);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const usuario = await exigirSessao();
    const body = (await lerCorpoJson(req)) as { comUsuarioId?: string; todas?: boolean };

    if (!body) {
      return Response.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }

    // M-16: PATCH valida o identificador igual ao POST (idCuid).
    if (body.comUsuarioId) {
      const idOk = idCuid(body.comUsuarioId, "Usuário da conversa");
      if (isErro(idOk)) {
        return Response.json({ erro: idOk.erro }, { status: 400 });
      }
      await db.mensagem.updateMany({
        where: { deId: body.comUsuarioId, paraId: usuario.id, lida: false },
        data: { lida: true },
      });
    } else if (body.todas) {
      await db.mensagem.updateMany({
        where: { paraId: usuario.id, lida: false },
        data: { lida: true },
      });
    }

    // Contrato delta: devolve APENAS as mensagens de minhas conversas
    // atualizadas nesta varredura (recibos de leitura) — sem estado fresco.
    const atualizadas = await db.mensagem.findMany({
      where: { paraId: usuario.id, lida: true, updatedAt: { gte: new Date(Date.now() - 10_000) } },
      include: {
        de: { select: { nome: true } },
        para: { select: { nome: true } },
      },
      orderBy: { updatedAt: "asc" },
      take: 100,
    });
    // Recibo de leitura em tempo real: quem ENVIOU recebe as mensagens agora
    // lidas pelo mesmo broadcast "nova_mensagem" (o cliente mescla por id).
    // Substitui a varredura de 1,5 s do antigo SSE /api/mensagens/stream.
    if (atualizadas.length && (body.comUsuarioId || body.todas)) {
      const porRemetente = new Map<string, Record<string, unknown>[]>();
      for (const m of atualizadas) {
        const lista = porRemetente.get(m.deId) ?? [];
        lista.push({
          id: m.id,
          deId: m.deId,
          de: m.de.nome,
          paraId: m.paraId,
          para: m.para.nome,
          texto: m.texto,
          lida: m.lida,
          createdAt: m.createdAt.toISOString(),
        });
        porRemetente.set(m.deId, lista);
      }
      after(() =>
        Promise.all(
          [...porRemetente].flatMap(([remetente, linhas]) =>
            linhas.slice(-20).map((linha) =>
              broadcastCanal(topicoMensagensUsuario(remetente), "nova_mensagem", linha, { privado: true }),
            ),
          ),
        ),
      );
    }
    return ok({
      mensagens: atualizadas.map((m) => ({
        id: m.id,
        deId: m.deId,
        de: m.de.nome,
        paraId: m.paraId,
        para: m.para.nome,
        texto: m.texto,
        lida: m.lida,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (erro) {
    return falha(erro);
  }
}
