import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit, supabaseAdminOuNull } from "@/lib/server/auth";
import { ok, falha, lerCorpoJson, corpoObjeto, textoDoCorpo } from "@/lib/server/http";
import { emailNorm, isErro } from "@/lib/server/validar";
import { ERRO_FILA_EMAIL, erroFilaEmail } from "@/lib/cadastro/fila-email";
import { limitarAsync, obterIp, resposta429 } from "@/lib/server/rate-limit";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { enviarEmail } from "@/lib/server/email";
import { emailRedefinirSenha } from "@/lib/email/redefinir-senha";
import { urlLinkRedefinicao } from "@/lib/cadastro/link-redefinicao";

/**
 * POST /api/auth/redefinir-senha — pedido público de link de redefinição.
 *
 * O app gera o token de recuperação no Supabase Auth com a service role
 * (admin.generateLink, que NÃO envia e-mail) e manda pelo SMTP da BION um
 * link direto para /redefinir-senha/link?token_hash=…&tipo=recovery, no mesmo
 * endereço em que a pessoa pediu (bionsaude.app, www.bionsaude.app ou
 * bion-telemedicina-simples.vercel.app). O token_hash não depende do cookie
 * PKCE, então o link abre em qualquer navegador/app de e-mail, e não passa
 * pelas Redirect URLs do Supabase.
 *
 * Antes (até dez/2026) era resetPasswordForEmail + e-mail do Supabase, que
 * voltava com um `code` PKCE e falhava em outro navegador ou caía na página
 * inicial quando o endereço não estava nas Redirect URLs.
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

    const admin = supabaseConfigurado() ? supabaseAdminOuNull() : null;
    if (admin) {
      // Conta legada ainda sem login no Auth: provisiona com senha aleatória
      // (ninguém a conhece) e e-mail confirmado; a prova de posse da caixa
      // postal é o próprio link de recuperação, que só chega ao dono.
      if (row && !row.supabaseId) {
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

      if (row) {
        const gerado = await admin.auth.admin.generateLink({ type: "recovery", email });
        const tokenHash = gerado.data?.properties?.hashed_token;
        if (gerado.error || !tokenHash) {
          // Fila/limite de e-mail do projeto não se aplica mais (não usamos o
          // envio do Supabase), mas mantém a mensagem de espera se vier.
          if (erroFilaEmail(gerado.error)) {
            console.warn("[redefinir-senha] limite do Supabase:", gerado.error?.message);
            return Response.json({ erro: ERRO_FILA_EMAIL }, { status: 429 });
          }
          // Erro do provedor fica no log: a resposta ao cliente não muda,
          // para não revelar se a conta existe.
          console.warn("[redefinir-senha] Supabase não gerou o link:", gerado.error?.message);
        } else {
          const link = urlLinkRedefinicao(req.nextUrl.origin, tokenHash);
          const envio = await enviarEmail({ para: email, ...emailRedefinirSenha(email, link) });
          if (!envio.ok) console.error("[redefinir-senha] e-mail não enviado:", envio.motivo);
        }
      }
    }

    await registrarAudit(
      row
        ? { id: row.id, nome: row.nome, email: row.email, role: row.role as "PACIENTE" | "MEDICO" | "ADMIN" | "CLINICA" | "CAPTADOR", precisaTrocarSenha: row.precisaTrocarSenha }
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
