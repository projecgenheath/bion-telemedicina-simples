import { botaoEmail, cascaEmail, escaparHtml, primeiroNome } from "./casca";
import { faltasDoMedico } from "./configuracao-medico";

export function emailLembreteConfiguracao(nome: string, urlApp: string, valor: number, horarios: string) {
  const base = urlApp.replace(/\/+$/, "");
  const painel = `${base}/medico`;
  const quem = primeiroNome(nome, "doutor(a)");
  const faltas = faltasDoMedico(valor, horarios);
  const assunto = "Sua agenda e o preço da consulta ainda não estão prontos";
  const itens: string[] = [];
  if (faltas.agenda) itens.push("os horários da agenda ainda não foram salvos");
  if (faltas.preco) itens.push("o preço da consulta ainda está no valor inicial de R$ 150");
  const frase = itens.join(" e ");
  const texto = [
    `Olá, ${quem}!`,
    "",
    `Faz 24 horas que seu cadastro na BION foi aprovado e ${frase}.`,
    "Sem agenda e preço, o paciente não consegue marcar com você.",
    "",
    `Abra o painel e salve os dois: ${painel}`,
    "",
    "Equipe BION",
  ].join("\n");
  const lista = [
    faltas.agenda ? "<li>Salve os <b>horários da agenda</b>.</li>" : "",
    faltas.preco ? "<li>Defina o <b>preço da consulta</b> (ainda está em R$ 150, o valor inicial).</li>" : "",
  ].join("");
  const corpo = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="em-card" style="background-color:#ffffff;border-radius:24px;border:1px solid rgba(36,36,36,0.08);"><tr><td style="padding:20px 18px;">
<p style="margin:0 0 12px 0;color:#242424;font-size:15px;line-height:1.5;">Olá, <b>${escaparHtml(quem)}</b>. Faz 24 horas que você foi aprovado e ${escaparHtml(frase)}.</p>
<ul style="margin:0 0 16px 0;padding-left:18px;color:#242424;font-size:14px;line-height:1.6;">${lista}</ul>
${botaoEmail(painel, "Configurar agora")}
</td></tr></table>`;
  const html = cascaEmail({
    preheader: "Falta salvar a agenda ou o preço da consulta.",
    etiqueta: "Configuração pendente",
    tituloHtml: `Falta a sua <b class="em-strong" style="font-weight:500;">agenda</b>`,
    subtitulo: "Sem horário e preço, o paciente não consegue marcar.",
    corpo,
  });
  return { assunto, texto, html };
}
