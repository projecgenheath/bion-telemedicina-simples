import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit, supabaseAdminOuNull } from "@/lib/server/auth";
import { ok, falha, lerCorpoJson, corpoObjeto, textoDoCorpo } from "@/lib/server/http";
import { emailNorm, isErro } from "@/lib/server/validar";
import { ERRO_FILA_EMAIL, erroFilaEmail } from "@/lib/cadastro/fila-email";
import { limitarAsync, obterIp, resposta429 } from "@/lib/server/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseConfigurado } from "@/lib/supabase/env";

/**
 * POST /api/auth/redefinir-senha — pedido público de link de redefinição.
 *
 * Antes o "Esqueci minha senha" era um mailto para o suporte: abria o app de
 * e-mail da pessoa com um rascunho para o administrador. Agora o próprio
 * sistema envia o link de recuperação do Supabase Auth para o e-mail da
 * conta; o link volta em /auth/callback?tipo=recovery.
 *
 * A resposta é SEMPRE a mesma, exista conta ou não: não vaza quais e-mails
 * têm conta BION. Limites por IP e por e-mail evitam spam de caixa de entrada.
 */
export async function POST(req: NextRequest) {
  try {
    const bruto = corpoObjeto(await lerCorpoJson(req));
    const emailOk = emailNorm(textoDoCorpo(bruto?.email));
    if (isErro(emailOk)) {
      return Response.json({ erro: "Informe um e-mail válido." }, { status: 400 });
    }
    const email = emailOk;

    const ip = obterIp(req);
    const tetoIp = await limitarAsync(`redefinir:ip:${ip}`, 5, 3_600_000);
    if (!tetoIp.permitido) return resposta429(tetoIp.restanteSeg);
    const tetoEmail = await limitarAsync(`redefinir:email:${email}`, 3, 3_600_000);
    if (!tetoEmail.permitido) return resposta429(tetoEmail.restanteSeg);

    const row = await db.user.findFirst({
      where: { email },
      select: { id: true, nome: true, email: true, role: true, supabaseId: true, precisaTrocarSenha: true },
    });

    if (supabaseConfigurado()) {
      // Conta legada ainda sem login no Auth: provisiona com senha aleatória
      // (ninguém a conhece) e e-mail confirmado; a prova de posse da caixa
      // postal é o próprio link de recuperação, que só chega ao dono.
      if (row && !row.supabaseId) {
        const admin = supabaseAdminOuNull();
        if (admin) {
          const criado = await admin.auth.admin.createUser({
            email,
            password: randomUUID(),
            email_confirm: true,
            user_metadata: { nome: row.nome },
          });
          if (criado.data.user) {
            await db.user.update({ where: { id: row.id }, data: { supabaseId: criado.data.user.id } });
          }
        }
      }
      const supabase = await createSupabaseServerClient();
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${req.nextUrl.origin}/auth/callback?tipo=recovery`,
      });
      // Fila de e-mail cheia é limite do projeto, não revela se a conta existe:
      // pode avisar a espera sem quebrar a proteção contra enumeração.
      if (erroFilaEmail(error)) {
        console.warn("[redefinir-senha] fila de e-mail do Supabase cheia:", error?.message);
        return Response.json({ erro: ERRO_FILA_EMAIL }, { status: 429 });
      }
      // Erro do provedor (caixa inexistente, SMTP…) fica no log: a resposta
      // ao cliente não muda, para não revelar se a conta existe.
      if (error) console.warn("[redefinir-senha] Supabase não enviou o link:", error.message);
    }

    await registrarAudit(
      row
        ? { id: row.id, nome: row.nome, email: row.email, role: row.role as "PACIENTE" | "MEDICO" | "ADMIN", precisaTrocarSenha: row.precisaTrocarSenha }
        : null,
      {
        acao: "SENHA_REDEFINICAO_SOLICITADA",
        categoria: "autenticacao",
        severidade: "info",
        // E-mail e IP fora da trilha (mesmo cuidado do login).
        detalhes: row ? "Link de redefinição de senha solicitado (e-mail omitido)" : "Pedido de redefinição para e-mail sem conta (omitido)",
        ...(row ? { entidade: "usuario", entidadeId: row.id } : {}),
      },
    ).catch(() => {});

    return ok({
      mensagem: "Se este e-mail tiver uma conta BION, enviamos um link de redefinição. Confira a caixa de entrada e o spam.",
    });
  } catch (e) {
    return falha(e);
  }
}
