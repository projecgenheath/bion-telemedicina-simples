/**
 * Conteúdo do e-mail de aprovação do médico (dez/2026). Pedido do dono:
 * avisar que foi aprovado, que pode entrar na plataforma, definir os
 * horários de atendimento, o preço da consulta, completar o cadastro e
 * enviar a foto de perfil. Módulo puro para poder ser testado direto.
 */

export interface ConteudoEmail {
  assunto: string;
  texto: string;
  html: string;
}

function escaparHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function emailAprovacaoMedico(nome: string, urlApp: string): ConteudoEmail {
  const base = urlApp.replace(/\/+$/, "");
  const entrar = `${base}/entrar`;
  const painel = `${base}/medico`;
  const primeiroNome = nome.trim().split(/\s+/)[0] || "doutor(a)";
  const assunto = "Seu cadastro na BION foi aprovado 🎉";
  const texto = [
    `Olá, ${primeiroNome}!`,
    "",
    "Seu cadastro de médico na BION foi aprovado. Você já pode entrar na plataforma com o e-mail e a senha que cadastrou:",
    entrar,
    "",
    "Agora, complete seu perfil para começar a atender:",
    "1. Defina seus horários de atendimento na agenda;",
    "2. Defina o preço da sua consulta;",
    "3. Complete o cadastro (formação, experiência, bio e especialidades);",
    "4. Envie uma foto de perfil — perfis com foto transmitem mais confiança aos pacientes.",
    "",
    `Tudo isso fica no seu painel: ${painel}`,
    "",
    "Qualquer dúvida, responda este e-mail.",
    "Equipe BION",
  ].join("\n");
  const nomeSeguro = escaparHtml(primeiroNome);
  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#0E1013;">
  <div style="background:#2F62C4;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
    <strong style="font-size:18px;">BION</strong>
  </div>
  <div style="background:#EFF3F4;padding:24px;border-radius:0 0 12px 12px;">
    <p>Olá, <strong>${nomeSeguro}</strong>!</p>
    <p>Seu cadastro de médico na BION foi <strong>aprovado</strong>. Você já pode entrar na plataforma com o e-mail e a senha que cadastrou.</p>
    <p style="margin:24px 0;">
      <a href="${entrar}" style="background:#2F62C4;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;display:inline-block;">Entrar na plataforma</a>
    </p>
    <p>Para começar a atender, complete seu perfil:</p>
    <ol style="padding-left:20px;line-height:1.8;">
      <li>Defina seus <strong>horários de atendimento</strong> na agenda;</li>
      <li>Defina o <strong>preço da sua consulta</strong>;</li>
      <li><strong>Complete o cadastro</strong> (formação, experiência, bio e especialidades);</li>
      <li>Envie uma <strong>foto de perfil</strong> — perfis com foto transmitem mais confiança aos pacientes.</li>
    </ol>
    <p>Tudo isso fica no <a href="${painel}" style="color:#2F62C4;">seu painel</a>.</p>
    <p style="color:#555;font-size:13px;">Qualquer dúvida, responda este e-mail.<br/>Equipe BION</p>
  </div>
</div>`.trim();
  return { assunto, texto, html };
}
