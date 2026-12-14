import { botaoEmail, cascaEmail, escaparHtml, primeiroNome } from "./casca";
import { quandoEmSaoPaulo } from "./configuracao-medico";

export type DadosConsultaEmail = {
  pacienteNome: string;
  medicoNome: string;
  especialidade: string;
  crm: string;
  inicio: Date;
  valorReais: number;
  urlApp: string;
};

function reais(n: number): string {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function cartao(miolo: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="em-card" style="background-color:#ffffff;border-radius:24px;border:1px solid rgba(36,36,36,0.08);"><tr><td style="padding:20px 18px;">${miolo}</td></tr></table>`;
}

const REGRAS = [
  "O botão Entrar na sala libera 30 minutos antes do horário.",
  "Use câmera e microfone. O teste é feito dentro da chamada.",
  "Entre até 10 minutos depois do horário. Depois disso a consulta pode não acontecer.",
  "Cancelar ou remarcar com 24 horas ou menos pode gerar multa de 50%.",
  "Se ninguém remarcar em 7 dias corridos depois de uma falta, o valor volta integral para o mesmo cartão.",
];

export function emailConsultaAgendada(d: DadosConsultaEmail) {
  const base = d.urlApp.replace(/\/+$/, "");
  const sala = `${base}/consulta`;
  const quem = primeiroNome(d.pacienteNome, "olá");
  const quando = quandoEmSaoPaulo(d.inicio);
  const medico = d.medicoNome.trim() || "seu médico";
  const assunto = `Consulta marcada com ${medico}`;
  const texto = [
    `Olá, ${quem}!`,
    "",
    `Sua consulta está marcada.`,
    `Médico: ${medico}`,
    `Especialidade: ${d.especialidade}`,
    d.crm ? `CRM: ${d.crm}` : "",
    `Quando: ${quando}`,
    `Valor: ${reais(d.valorReais)}`,
    "",
    `Para entrar na sala: ${sala}`,
    "",
    "Como funciona:",
    ...REGRAS.map((r, i) => `${i + 1}. ${r}`),
    "",
    "Equipe BION",
  ]
    .filter((l) => l !== "")
    .join("\n");
  const linhas = [
    ["Médico", medico],
    ["Especialidade", d.especialidade],
    d.crm ? ["CRM", d.crm] : null,
    ["Quando", quando],
    ["Valor", reais(d.valorReais)],
  ].filter((x): x is [string, string] => !!x);
  const tabela = linhas
    .map(
      ([k, v]) =>
        `<tr><td class="em-mudo" style="padding:6px 0;color:#6e6e6e;font-size:13px;width:110px;">${escaparHtml(k)}</td><td style="padding:6px 0;color:#242424;font-size:14px;font-weight:500;">${escaparHtml(v)}</td></tr>`,
    )
    .join("");
  const regras = REGRAS.map((r) => `<li style="margin:0 0 6px 0;">${escaparHtml(r)}</li>`).join("");
  const corpo = [
    cartao(`<p style="margin:0 0 12px 0;color:#242424;font-size:15px;">Olá, <b>${escaparHtml(quem)}</b>. Sua consulta está marcada.</p><table role="presentation" width="100%">${tabela}</table><div style="height:14px;"></div>${botaoEmail(sala, "Como entrar na consulta")}`),
    `<div style="height:14px;"></div>`,
    cartao(`<p class="em-strong" style="margin:0 0 8px 0;color:#242424;font-size:15px;font-weight:500;">Regras desta consulta</p><ul style="margin:0;padding-left:18px;color:#242424;font-size:13px;line-height:1.5;">${regras}</ul>`),
  ].join("");
  return {
    assunto,
    texto,
    html: cascaEmail({
      preheader: `Consulta com ${medico} em ${quando}.`,
      etiqueta: "Consulta marcada",
      tituloHtml: `Sua consulta está <b class="em-strong" style="font-weight:500;">marcada</b>`,
      subtitulo: "O resumo, o caminho da sala e as regras estão abaixo.",
      corpo,
    }),
  };
}

export function emailConsultaEm30Min(d: DadosConsultaEmail) {
  const base = d.urlApp.replace(/\/+$/, "");
  const sala = `${base}/consulta`;
  const quem = primeiroNome(d.pacienteNome, "olá");
  const medico = d.medicoNome.trim() || "seu médico";
  const quando = quandoEmSaoPaulo(d.inicio);
  const assunto = `Sua consulta com ${medico} começa em 30 minutos`;
  const texto = [
    `Olá, ${quem}!`,
    "",
    `Sua consulta com ${medico} (${d.especialidade}) começa em cerca de 30 minutos, ${quando}.`,
    "Abra o app, libere câmera e microfone e toque em Entrar na sala.",
    sala,
    "",
    "Equipe BION",
  ].join("\n");
  const corpo = cartao(
    `<p style="margin:0 0 12px 0;color:#242424;font-size:15px;line-height:1.5;">Olá, <b>${escaparHtml(quem)}</b>. Sua consulta com <b>${escaparHtml(medico)}</b> (${escaparHtml(d.especialidade)}) começa em cerca de 30 minutos.</p><p class="em-mudo" style="margin:0 0 14px 0;color:#6e6e6e;font-size:13px;">${escaparHtml(quando)}. Libere câmera e microfone e entre na sala.</p>${botaoEmail(sala, "Entrar na sala")}`,
  );
  return {
    assunto,
    texto,
    html: cascaEmail({
      preheader: "Sua consulta começa em cerca de 30 minutos.",
      etiqueta: "Consulta em 30 minutos",
      tituloHtml: `Está quase na <b class="em-strong" style="font-weight:500;">hora</b>`,
      subtitulo: "Abra o app e entre na sala.",
      corpo,
    }),
  };
}
