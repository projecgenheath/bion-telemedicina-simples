/**
 * Casca visual dos e-mails da BION, igual às telas de acesso do app:
 * fundo #EFF3F4, cartão branco de 24px, Poppins leve, botão pílula #76A1F3.
 * HTML de e-mail: tabelas, CSS inline, sem script.
 */

export function escaparHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function primeiroNome(nome: string, reserva: string): string {
  return nome.trim().split(/\s+/)[0] || reserva;
}

export function botaoEmail(href: string, rotulo: string): string {
  const link = escaparHtml(href);
  const texto = escaparHtml(rotulo);
  return `<a class="em-btn" href="${link}" style="display:block;background-color:#76a1f3;border-radius:999px;text-decoration:none;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td class="em-btn-rotulo" style="padding:15px 8px 15px 22px;color:#242424;font-size:15px;font-weight:500;line-height:1.2;">${texto}</td>
<td width="54" align="center" style="padding:7px 8px 7px 0;"><span class="em-seta" style="display:inline-block;width:39px;height:39px;border-radius:999px;background-color:#242424;color:#ffffff;font-size:17px;line-height:39px;text-align:center;">&#8599;</span></td>
</tr></table></a>`;
}

export function cascaEmail(opts: { preheader: string; etiqueta: string; tituloHtml: string; subtitulo: string; corpo: string }): string {
  const pre = escaparHtml(opts.preheader);
  const etiqueta = escaparHtml(opts.etiqueta);
  const sub = escaparHtml(opts.subtitulo);
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<style>
body,table,td,a,span,p,h1{font-family:'Poppins','Segoe UI',Arial,Helvetica,sans-serif;}
@media (prefers-color-scheme: dark){
.em-bg{background-color:#0e1013!important;}
.em-card{background-color:#181b20!important;border-color:rgba(255,255,255,0.10)!important;}
.em-card p,.em-card li,.em-card td{color:#f2f4f7!important;}
.em-chip{background-color:#20242a!important;border-color:rgba(255,255,255,0.10)!important;color:#a9b0ba!important;}
.em-title,.em-strong{color:#f2f4f7!important;}
.em-sub,.em-foot,.em-card .em-mudo{color:#a9b0ba!important;}
.em-link{color:#9dbcf7!important;}
.em-btn{background-color:#76a1f3!important;}
.em-btn .em-btn-rotulo{color:#242424!important;}
.em-seta{background-color:#242424!important;color:#ffffff!important;}
.em-aviso{background-color:#23324a!important;color:#f2f4f7!important;}
}
</style></head>
<body class="em-bg" style="margin:0;padding:0;background-color:#eff3f4;">
<div style="display:none;max-height:0;overflow:hidden;">${pre}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="em-bg" style="background-color:#eff3f4;padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="448" cellpadding="0" cellspacing="0" style="max-width:448px;width:100%;">
<tr><td align="center" style="padding:4px 0 24px 0;">
<span style="display:inline-block;width:64px;height:64px;border-radius:999px;background-color:#ffffff;border:1px solid rgba(36,36,36,0.08);line-height:64px;text-align:center;">
<img src="https://bion-telemedicina-simples.vercel.app/icons/icon-192.png" width="40" height="40" alt="BION" style="display:inline-block;vertical-align:middle;border-radius:999px;">
</span></td></tr>
<tr><td style="padding:0 4px;">
<span class="em-chip" style="display:inline-block;padding:7px 13px;border-radius:999px;background-color:#ffffff;border:1px solid rgba(36,36,36,0.08);font-size:12px;color:#6e6e6e;"><span style="display:inline-block;width:7px;height:7px;border-radius:999px;background-color:#76a1f3;vertical-align:middle;margin-right:7px;"></span>${etiqueta}</span>
<h1 class="em-title" style="margin:14px 0 8px 0;color:#242424;font-size:28px;line-height:1.14;letter-spacing:-0.02em;font-weight:300;">${opts.tituloHtml}</h1>
<p class="em-sub" style="margin:0 0 18px 0;color:#6e6e6e;font-size:14px;line-height:1.5;">${sub}</p>
</td></tr>
<tr><td style="padding:0 4px;">${opts.corpo}</td></tr>
<tr><td style="padding:18px 8px 0 8px;">
<p class="em-foot" style="margin:0;color:#6e6e6e;font-size:12px;line-height:1.5;">Conexão segura. Seus dados de saúde seguem a LGPD.<br>BION Telemedicina</p>
</td></tr>
</table></td></tr></table></body></html>`;
}
