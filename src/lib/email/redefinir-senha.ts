import { botaoEmail, cascaEmail, escaparHtml } from "./casca";
import type { ConteudoEmail } from "./aprovacao-medico";

/**
 * E-mail de redefinição de senha enviado pelo SMTP da BION (dez/2026).
 * Mesmo texto do modelo do Supabase (supabase/emails/redefinir-senha.html),
 * mas o botão leva direto ao app com token_hash, sem passar pelo
 * /auth/v1/verify (que depende do cookie PKCE do navegador que pediu).
 */
export function emailRedefinirSenha(email: string, link: string): ConteudoEmail {
  const assunto = "Redefina sua senha na BION";
  const texto = [
    "Vamos criar uma nova senha",
    "",
    `Recebemos um pedido para redefinir a senha da conta ${email}.`,
    "",
    "Abra este endereço para escolher a nova senha:",
    link,
    "",
    "O link vale por 1 hora e só pode ser usado uma vez. Se ele expirar, peça outro em Entrar → Esqueci minha senha.",
    "",
    "Não foi você? Pode ignorar este e-mail. Sua senha atual continua valendo.",
    "",
    "BION Telemedicina · Consulta médica por vídeo, sem sair de casa.",
  ].join("\n");

  const href = escaparHtml(link);
  const html = cascaEmail({
    preheader: "Use o botão abaixo para criar uma nova senha na BION. O link vale por 1 hora.",
    etiqueta: "Redefinição de senha",
    tituloHtml: "Vamos criar uma<br><b class=\"em-strong\" style=\"font-weight:500;\">nova senha</b>",
    subtitulo: `Recebemos um pedido para redefinir a senha da conta ${email}.`,
    corpo: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="em-card" style="background-color:#ffffff;border-radius:24px;border:1px solid rgba(36,36,36,0.08);">
  <tr><td style="padding:20px 18px;">
    <p style="margin:0 0 14px 0;color:#242424;font-size:13px;font-weight:500;">Toque no botão para escolher a nova senha com segurança:</p>
    ${botaoEmail(link, "Criar nova senha")}
    <p style="margin:12px 0 0 0;color:#6e6e6e;font-size:12px;line-height:1.5;">Se o botão não abrir, copie este endereço:<br>
    <a href="${href}" style="color:#2f62c4;word-break:break-all;">${href}</a></p>
  </td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;"><tr><td style="padding:14px 16px;border-radius:16px;background-color:#dee8f4;color:#242424;font-size:13px;line-height:1.45;">O link vale por <b style="font-weight:500;">1 hora</b> e só pode ser usado uma vez. Se ele expirar, peça outro em <b style="font-weight:500;">Entrar &rarr; Esqueci minha senha</b>.</td></tr></table>
<p style="margin:14px 0 0 0;color:#6e6e6e;font-size:13px;line-height:1.5;">Não foi você? <b style="font-weight:500;color:#242424;">Pode ignorar este e-mail.</b> Sua senha atual continua valendo e ninguém entra na sua conta sem este link.</p>`,
  });
  return { assunto, texto, html };
}
