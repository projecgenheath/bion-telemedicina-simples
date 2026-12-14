import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { falha, lerCorpoJson, ok } from "@/lib/server/http";
import { limitarAsync, obterIp, resposta429 } from "@/lib/server/rate-limit";
import {
  LIMITE_VISITAS_POR_MIN,
  classificarPagina,
  hashFbclid,
  podeAtribuir,
  rotuloDaPagina,
  salDoDia,
  textoCurto,
} from "@/lib/visitas-logica";

export const dynamic = "force-dynamic";

/**
 * POST /api/visitas
 *
 * Conta uma visita da landing ou da pagina publica de um medico (/p/<id>).
 * Rota publica e sem sessao de proposito: o contador precisa funcionar para
 * quem chega do anuncio, antes de qualquer login.
 *
 * O que NAO entra no banco: IP, user-agent, cookie, id de usuario, dado de
 * saude e a URL crua. `pagina` guarda so "/", "/p/<id confirmado>" ou "outra";
 * o `fbclid` so entra como hash e so com consentimento.
 *
 * Devolve o id da linha, e so ele: o componente guarda esse id na memoria da
 * aba para pedir a atribuicao no aceite (PATCH abaixo). Nada de identificador
 * de aparelho, nada persistido no navegador.
 */
export async function POST(req: NextRequest) {
  try {
    // Rota publica, entao o teto por IP evita que ela vire porta de spam no
    // banco. O IP so existe na chave do limitador (TTL curto, como no /api/cep)
    // e nunca e gravado junto da visita.
    const teto = await limitarAsync(`visitas:ip:${obterIp(req)}`, LIMITE_VISITAS_POR_MIN, 60_000);
    if (!teto.permitido) return resposta429(teto.restanteSeg);

    const corpo = (await lerCorpoJson(req)) as Record<string, unknown> | null;
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
      return Response.json({ erro: "Corpo invalido." }, { status: 400 });
    }

    const consentiu = corpo.consentimento === 1 || corpo.consentimento === true;

    // A rota entrega o caminho, nunca a URL inteira. O id do perfil so e
    // aceito depois de existir na tabela de perfis; o resto cai em "outra".
    const alvo = classificarPagina(corpo.pagina);
    let idConfirmado: string | null = null;
    if (alvo.tipo === "perfil") {
      const perfil = await db.perfilMedico.findUnique({
        where: { id: alvo.id },
        select: { id: true },
      });
      idConfirmado = perfil?.id ?? null;
    }
    const pagina = rotuloDaPagina(alvo, idConfirmado);

    // Sem segredo configurado nao ha hash: grava null em vez do identificador cru.
    const segredo = process.env.VISITAS_SAL?.trim() || process.env.CRON_SECRET?.trim() || null;
    const agora = new Date();

    const linha = await db.visitaLanding.create({
      data: {
        pagina,
        origem: textoCurto(corpo.utm_source),
        midia: textoCurto(corpo.utm_medium),
        campanha: textoCurto(corpo.utm_campaign),
        conteudo: textoCurto(corpo.utm_content),
        termo: textoCurto(corpo.utm_term),
        fbclidHash: consentiu ? hashFbclid(corpo.fbclid, segredo ? salDoDia(agora, segredo) : null) : null,
      },
      select: { id: true },
    });

    return ok({ registrado: true, visitaId: linha.id });
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * PATCH /api/visitas
 *
 * A mesma visita volta quando a pessoa aceita o banner, para a linha ganhar o
 * hash do `fbclid`. Nao cria linha nova, entao nao dobra a contagem.
 *
 * `visitaId` e o id da propria linha, entregue pelo POST e guardado so na
 * memoria da aba. Se a pessoa recusou, a linha nao tem hash e a janela
 * (`podeAtribuir`) impede reescrever visita antiga. Sem `visitaId` valido ou
 * sem consentimento, responde `atualizado: false` e nao toca em nada.
 */
export async function PATCH(req: NextRequest) {
  try {
    const teto = await limitarAsync(`visitas:ip:${obterIp(req)}`, LIMITE_VISITAS_POR_MIN, 60_000);
    if (!teto.permitido) return resposta429(teto.restanteSeg);

    const corpo = (await lerCorpoJson(req)) as Record<string, unknown> | null;
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
      return Response.json({ erro: "Corpo invalido." }, { status: 400 });
    }

    const consentiu = corpo.consentimento === 1 || corpo.consentimento === true;
    const visitaId = textoCurto(corpo.visitaId, 40);
    if (!consentiu || !visitaId) return ok({ atualizado: false });

    const linha = await db.visitaLanding.findUnique({
      where: { id: visitaId },
      select: { criadoEm: true, fbclidHash: true },
    });

    const agora = new Date();
    if (!linha || !podeAtribuir(linha, agora)) return ok({ atualizado: false });

    const segredo = process.env.VISITAS_SAL?.trim() || process.env.CRON_SECRET?.trim() || null;
    const hash = hashFbclid(corpo.fbclid, segredo ? salDoDia(agora, segredo) : null);
    if (!hash) return ok({ atualizado: false });

    await db.visitaLanding.update({
      where: { id: visitaId },
      data: { fbclidHash: hash },
    });

    return ok({ atualizado: true });
  } catch (erro) {
    return falha(erro);
  }
}
