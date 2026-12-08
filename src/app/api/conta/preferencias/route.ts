import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirSessao } from "@/lib/server/auth";
import { ok, falha } from "@/lib/server/http";
import {
  LIMITE_CORPO_PREFERENCIAS,
  normalizarPreferencias,
  temChaves,
} from "@/lib/preferencias-conta-logica";

/**
 * GET/PUT /api/conta/preferencias — preferências da PRÓPRIA conta (tema,
 * densidade, tour visto e, para o médico, os parâmetros da grade da agenda).
 * Sem id na URL: cada sessão lê e grava só a própria linha, para qualquer
 * papel (o admin também só a dele). Chaves fixas e validadas por papel.
 *
 * PUT { dados, modo }:
 *  - modo "gravar" (padrão): o que veio substitui as mesmas chaves na nuvem;
 *  - modo "migrar": 1ª abertura depois do update — sobe o que estava no
 *    aparelho SEM sobrescrever chave que a nuvem já tem (a nuvem vence,
 *    mesmo com dois aparelhos migrando ao mesmo tempo).
 *
 * Depende da tabela da migration 20261208d. Sem ela, responde erro e o
 * cliente segue com a cópia do aparelho (nada se perde).
 */
export async function GET() {
  try {
    const s = await exigirSessao();
    const linha = await db.preferenciaUsuario.findUnique({ where: { userId: s.id } });
    return ok({ existe: !!linha, dados: normalizarPreferencias(linha?.dados ?? {}, s.role) });
  } catch (erro) {
    return falha(erro);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const s = await exigirSessao();
    const bruto = await req.text();
    if (bruto.length > LIMITE_CORPO_PREFERENCIAS) {
      return Response.json({ erro: "Dados enviados excedem o tamanho permitido." }, { status: 413 });
    }
    let corpo: unknown;
    try {
      corpo = JSON.parse(bruto);
    } catch {
      return Response.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
      return Response.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }
    const { dados, modo } = corpo as { dados?: unknown; modo?: unknown };
    const patch = normalizarPreferencias(dados, s.role);
    if (!temChaves(patch)) return Response.json({ erro: "Nada para salvar." }, { status: 400 });
    const migrar = modo === "migrar";
    const json = JSON.stringify(patch);
    // Mescla atômica no JSONB: "gravar" = novo || atual (novo vence);
    // "migrar" = atual || novo (o que já está na nuvem vence).
    const linhas = migrar
      ? await db.$queryRaw<{ dados: unknown }[]>`
          INSERT INTO public."PreferenciaUsuario" ("userId", "dados", "atualizadoEm")
          VALUES (${s.id}, ${json}::jsonb, CURRENT_TIMESTAMP)
          ON CONFLICT ("userId") DO UPDATE
            SET "dados" = EXCLUDED."dados" || public."PreferenciaUsuario"."dados",
                "atualizadoEm" = CURRENT_TIMESTAMP
          RETURNING "dados"`
      : await db.$queryRaw<{ dados: unknown }[]>`
          INSERT INTO public."PreferenciaUsuario" ("userId", "dados", "atualizadoEm")
          VALUES (${s.id}, ${json}::jsonb, CURRENT_TIMESTAMP)
          ON CONFLICT ("userId") DO UPDATE
            SET "dados" = public."PreferenciaUsuario"."dados" || EXCLUDED."dados",
                "atualizadoEm" = CURRENT_TIMESTAMP
          RETURNING "dados"`;
    return ok({ existe: true, dados: normalizarPreferencias(linhas[0]?.dados ?? {}, s.role) });
  } catch (erro) {
    return falha(erro);
  }
}
