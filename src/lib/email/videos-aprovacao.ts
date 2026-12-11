/**
 * Vídeos curtos do e-mail de aprovação do médico.
 * videoUrl .mp4 vira um GIF no mesmo caminho. O e-mail mostra a imagem animada.
 * null = ainda sem arquivo. O botão abre a tela no app.
 */
export type VideoAprovacao = {
  id: "agenda" | "preco" | "foto" | "perfil" | "link";
  titulo: string;
  texto: string;
  /** Caminho no app, depois da origem. */
  tela: string;
  videoUrl: string | null;
};

export const VIDEOS_APROVACAO: VideoAprovacao[] = [
  {
    id: "agenda",
    titulo: "Agenda e horários",
    texto: "Defina os horários em que você atende.",
    tela: "/medico",
    videoUrl: "/videos/email/tutorial-medico-01-agenda.mp4",
  },
  {
    id: "preco",
    titulo: "Preço da consulta",
    texto: "Escolha o valor. Você fica com 90%.",
    tela: "/medico",
    videoUrl: "/videos/email/tutorial-medico-02-preco.mp4",
  },
  {
    id: "foto",
    titulo: "Foto de perfil",
    texto: "Uma foto deixa o perfil mais confiável.",
    tela: "/medico?painel=perfil",
    videoUrl: "/videos/email/tutorial-medico-03-foto.mp4",
  },
  {
    id: "perfil",
    titulo: "Perfil público",
    texto: "É assim que o paciente vê você.",
    tela: "/medico?painel=perfil",
    videoUrl: "/videos/email/tutorial-medico-04-perfil-publico.mp4",
  },
  {
    id: "link",
    titulo: "Link para compartilhar",
    texto: "Copie o link do perfil e envie para os pacientes.",
    tela: "/medico?painel=perfil",
    videoUrl: "/videos/email/tutorial-medico-05-link.mp4",
  },
];
