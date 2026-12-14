import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { falha, lerCorpoJson, ok } from "@/lib/server/http";
import { limitarAsync, obterIp, resposta429 } from "@/lib/server/rate-limit";
import { LIMITE_VISITAS_POR_MIN, hashFbclid, paginaLimpa, salDoDia, textoCurto } from "@/lib/visitas-logica";

export const dynamic = "force-dynamic";

/**
 * POST /api/visitas
 *
 * Conta uma visita da landing. Rota pública e sem sessão de propósito: o
 * contador precisa funcionar para quem chega do anúncio, antes de qualquer
 * login.
 *
 * O que NÃO entra no banco: IP, user-agent, cookie, id de usuário, dado de
 * saúde. O `fbclid` só é gravado como hash e só com `consentimento: 1`.
 */
export async function POST(req: NextRequest) {
  try {
    // Rota pública, então o teto por IP evita que ela vire porta de spam no
    // banco. O IP só existe na chave do limitador (TTL curto, como no /api/cep)
    // e nunca é gravado junto da visita.
    const teto = await limitarAsync(`visitas:ip:${obterIp(req)}`, LIMITE_VISITAS_POR_MIN, 60_000);
    if (!teto.permitido) return resposta429(teto.restanteSeg);

    const corpo = (await lerCorpoJson(req)) as Record<string, unknown> | null;
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
      return Response.json({ erro: "Corpo invalido." }, { status: 400 });
    }

    const consentiu = corpo.consentimento === 1 || corpo.consentimento === true;
    // Sem segredo configurado nao ha hash: grava null em vez do identificador cru.
    const segredo = process.env.VISITAS_SAL?.trim() || process.env.CRON_SECRET?.trim() || null;
    const agora = new Date();

    await db.visitaLanding.create({
      data: {
        pagina: paginaLimpa(corpo.pagina),
        origem: textoCurto(corpo.utm_source),
        midia: textoCurto(corpo.utm_medium),
        campanha: textoCurto(corpo.utm_campaign),
        conteudo: textoCurto(corpo.utm_content),
        termo: textoCurto(corpo.utm_term),
        fbclidHash: consentiu ? hashFbclid(corpo.fbclid, segredo ? salDoDia(agora, segredo) : null) : null,
      },
    });

    return ok({ registrado: true });
  } catch (erro) {
    return falha(erro);
  }
}
