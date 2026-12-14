import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import {
  exigirSessaoPermitindoTrocaSenha,
  hashSenha,
  tokenSessaoAtual,
  registrarAudit,
  supabaseAdminOuNull,
  COOKIE_RECUPERACAO,
} from "@/lib/server/auth";
import { ok, falha, lerCorpoJson, corpoObjeto, textoDoCorpo } from "@/lib/server/http";
import { validarSenhaForte } from "@/lib/server/rate-limit";

/**
 * POST /api/auth/redefinir-senha/confirmar — define a nova senha de quem
 * chegou pelo link de recuperação do e-mail.
 *
 * Exige a sessão aberta pelo /auth/callback (tipo=recovery) E o cookie curto
 * de recuperação que só aquele callback grava: uma sessão normal não define
 * senha sem a atual por aqui (continua em /api/auth/senha). O cookie é
 * consumido no sucesso: o link não serve de porta aberta permanente.
 */
export async function POST(req: NextRequest) {
  try {
    const usuario = await exigirSessaoPermitindoTrocaSenha();
    const jar = await cookies();
    if (!jar.get(COOKIE_RECUPERACAO)?.value) {
      return Response.json(
        { erro: "Link de redefinição inválido ou expirado. Peça um novo em Entrar → Esqueci minha senha." },
        { status: 403 },
      );
    }

    const bruto = corpoObjeto(await lerCorpoJson(req));
    const novaSenha = textoDoCorpo(bruto?.novaSenha) ?? "";
    const erroSenha = validarSenhaForte(novaSenha);
    if (erroSenha) return Response.json({ erro: erroSenha }, { status: 400 });

    const user = await db.user.findUnique({ where: { id: usuario.id } });
    if (!user) return Response.json({ erro: "Usuário não encontrado." }, { status: 404 });

    // 1) Supabase Auth (fonte da verdade do login), pela service role: a
    //    sessão de recuperação já provou a posse da caixa postal.
    if (user.supabaseId) {
      const admin = supabaseAdminOuNull();
      if (!admin) {
        return Response.json({ erro: "Não foi possível atualizar a senha. Tente novamente." }, { status: 500 });
      }
      const { error } = await admin.auth.admin.updateUserById(user.supabaseId, { password: novaSenha });
      if (error) {
        console.error("[redefinir-senha/confirmar] Supabase recusou a nova senha:", error.message);
        return Response.json({ erro: "Não foi possível atualizar a senha. Tente novamente." }, { status: 400 });
      }
    }

    // 2) Espelho Prisma (login legado / migração), como na troca autenticada.
    await db.user.update({
      where: { id: usuario.id },
      data: { senhaHash: await hashSenha(novaSenha), precisaTrocarSenha: false },
    });

    const tokenAtual = await tokenSessaoAtual();
    await db.sessao.deleteMany({
      where: { userId: usuario.id, ...(tokenAtual ? { id: { not: tokenAtual } } : {}) },
    });

    jar.delete(COOKIE_RECUPERACAO);

    await registrarAudit(usuario, {
      acao: "SENHA_ALTERADA",
      categoria: "autenticacao",
      severidade: "info",
      detalhes: "Senha redefinida pelo link de recuperação do e-mail; demais sessões legadas revogadas",
    });

    return ok({ mensagem: "Senha definida com sucesso.", role: usuario.role });
  } catch (e) {
    return falha(e);
  }
}
