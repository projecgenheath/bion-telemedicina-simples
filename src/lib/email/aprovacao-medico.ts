/**
 * E-mail de aprovação do médico: boas-vindas, próximos passos e os vídeos
 * curtos de cada tela (ou o link da tela, enquanto o vídeo não chega).
 */
import { botaoEmail, cascaEmail, escaparHtml, primeiroNome } from "./casca";
import { VIDEOS_APROVACAO } from "./videos-aprovacao";

export interface ConteudoEmail {
  assunto: string;
  texto: string;
  html: string;
}

function cartao(miolo: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="em-card" style="background-color:#ffffff;border-radius:24px;border:1px solid rgba(36,36,36,0.08);"><tr><td style="padding:20px 18px;">${miolo}</td></tr></table>`;
}

/** Caminho do app vira link absoluto. O e-mail mostra o GIF. Sem arquivo, abre a tela. */
function linkVideo(base: string, videoUrl: string | null, tela: string): { url: string; gif: string | null } {
  if (!videoUrl) return { url: `${base}${tela}`, gif: null };
  const url = videoUrl.startsWith("http") ? videoUrl : `${base}${videoUrl}`;
  const gif = url.replace(/\.mp4(?=$|\?)/i, ".gif");
  return { url, gif: gif === url ? null : gif };
}

export function emailAprovacaoMedico(nome: string, urlApp: string, medicoId?: string): ConteudoEmail {
  const base = urlApp.replace(/\/+$/, "");
  const entrar = `${base}/entrar`;
  const painel = `${base}/medico`;
  const perfilPublico = medicoId ? `${base}/p/${medicoId}` : painel;
  const quem = primeiroNome(nome, "doutor(a)");
  const assunto = "Bem-vindo à BION: seu cadastro foi aprovado";
  const passos = VIDEOS_APROVACAO.map((v, i) => {
    const { url, gif } = linkVideo(base, v.videoUrl, v.tela);
    return `${i + 1}. ${v.titulo}: ${v.texto} ${gif ? `Animação: ${gif}` : `Abrir esta tela: ${url}`}`;
  });
  const texto = [
    `Olá, ${quem}!`,
    "",
    "Bem-vindo à BION. Seu cadastro de médico foi aprovado. Você já pode entrar na plataforma com o e-mail e a senha que cadastrou:",
    entrar,
    "",
    "Para começar a atender, complete seu perfil:",
    "1. Defina seus horários de atendimento na agenda;",
    "2. Defina o preço da sua consulta;",
    "3. Complete o cadastro (formação, experiência, bio e especialidades);",
    "4. Envie uma foto de perfil;",
    "5. Abra o perfil público, copie o link e compartilhe com seus pacientes.",
    "",
    `Perfil público: ${perfilPublico}`,
    `Painel: ${painel}`,
    "",
    "Vídeos curtos de cada tela:",
    ...passos,
    "",
    "Qualquer dúvida, responda este e-mail.",
    "Equipe BION",
  ].join("\n");

  const nomeSeguro = escaparHtml(quem);
  const itens = VIDEOS_APROVACAO.map((v) => {
    const { url, gif } = linkVideo(base, v.videoUrl, v.tela);
    const titulo = escaparHtml(v.titulo);
    const figura = gif
      ? `<a href="${escaparHtml(gif)}" style="text-decoration:none;"><img src="${escaparHtml(gif)}" width="220" alt="${titulo}" style="display:block;width:100%;max-width:220px;height:auto;border-radius:16px;border:0;"></a>`
      : `<a href="${escaparHtml(url)}" style="color:#2f62c4;font-size:13px;font-weight:500;text-decoration:none;">Abrir esta tela</a>`;
    return `<tr><td style="padding:0 0 16px 0;">
<p class="em-strong" style="margin:0 0 4px 0;color:#242424;font-size:15px;font-weight:500;">${titulo}</p>
<p class="em-sub" style="margin:0 0 8px 0;color:#6e6e6e;font-size:13px;line-height:1.45;">${escaparHtml(v.texto)}</p>
${figura}
</td></tr>`;
  }).join("");

  const corpo = [
    cartao(`<p style="margin:0 0 12px 0;color:#242424;font-size:15px;line-height:1.5;">Olá, <b class="em-strong">${nomeSeguro}</b>. Bem-vindo à BION. Seu cadastro foi <b>aprovado</b> e você já pode entrar com o e-mail e a senha que cadastrou.</p>${botaoEmail(entrar, "Entrar na plataforma")}`),
    `<div style="height:14px;"></div>`,
    cartao(`<p class="em-strong" style="margin:0 0 8px 0;color:#242424;font-size:15px;font-weight:500;">Complete seu perfil</p>
<ol style="margin:0;padding-left:18px;color:#242424;font-size:14px;line-height:1.7;">
<li>Defina seus <b>horários de atendimento</b> na agenda;</li>
<li>Defina o <b>preço da sua consulta</b>;</li>
<li><b>Complete o cadastro</b> (formação, experiência, bio e especialidades);</li>
<li>Envie uma <b>foto de perfil</b>;</li>
<li>Abra o <b>perfil público</b>, copie o link e compartilhe.</li>
</ol>
<p style="margin:12px 0 0 0;font-size:13px;"><a class="em-link" href="${escaparHtml(perfilPublico)}" style="color:#2f62c4;">Seu perfil público</a></p>`),
    `<div style="height:14px;"></div>`,
    cartao(`<p class="em-strong" style="margin:0 0 12px 0;color:#242424;font-size:15px;font-weight:500;">Veja cada tela</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itens}</table>`),
  ].join("");

  const html = cascaEmail({
    preheader: "Seu cadastro foi aprovado. Falta agenda, preço, foto e o link do perfil.",
    etiqueta: "Cadastro aprovado",
    tituloHtml: `Bem-vindo à <b class="em-strong" style="font-weight:500;">BION</b>`,
    subtitulo: "Seu cadastro de médico foi aprovado. Estes são os próximos passos.",
    corpo,
  });
  return { assunto, texto, html };
}
