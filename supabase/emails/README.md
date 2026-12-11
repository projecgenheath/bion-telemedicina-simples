# E-mails do Supabase Auth

Modelos dos e-mails de segurança que o Supabase Auth envia (quem pede redefinição de senha, troca de e-mail ou código de verificação recebe destes). Ficam no painel: **Authentication → Emails**.

| Arquivo | Modelo no painel | Assunto salvo |
| --- | --- | --- |
| `redefinir-senha.html` | Reset password | Redefina sua senha na BION |
| `trocar-email.html` | Change email address | Confirme seu novo e-mail na BION |
| `codigo-verificacao.html` | Reauthentication | Seu código de verificação da BION |

Como aplicar: abra o modelo, cole o conteúdo do arquivo em **source** (o editor de HTML, não o de texto rico), salve o assunto da tabela e clique em **Save changes**. O `preview` do painel mostra as variáveis cruas (`{{ .Email }}`), isso é normal; a substituição acontece no envio.

## Regras do arquivo

- HTML de e-mail: tabelas, CSS inline, sem script. O bloco `<style>` só traz o modo escuro e a fonte; nada essencial depende dele.
- Variáveis Go do Supabase: `{{ .ConfirmationURL }}`, `{{ .Email }}`, `{{ .NewEmail }}`, `{{ .Token }}`.
- Mesma casca dos outros e-mails da BION (fundo `#eff3f4`, cartão branco de 24px, botão pílula `#76a1f3`), para o e-mail parecer o app.
- Texto em português e curto. Nada de "clique aqui": o botão diz o que faz.

Confirmação de cadastro e link mágico estão desligados no projeto, por isso não têm modelo aqui: o e-mail de confirmação de conta é enviado pelo próprio app (`src/lib/email/casca.ts`).