import type { Metadata } from "next";

/**
 * Página separada para os anúncios do Google (/consulta-video).
 * Layout próprio: não usa o componente da página inicial (Landing.tsx).
 *
 * Metadados próprios, sem herdar o Open Graph da home: a imagem
 * a imagem /og-image.png da home tem uma palavra proibida nesta página, então ela não é usada aqui.
 */
export const metadata: Metadata = {
  title: "Consulta médica por vídeo | BION",
  description:
    "Agende sua consulta médica por vídeo com a BION. Escolha o médico e o horário e converse pelo navegador, sem instalar aplicativo.",
  openGraph: {
    title: "Consulta médica por vídeo | BION",
    description:
      "Agende sua consulta médica por vídeo com a BION. Escolha o médico e o horário e converse pelo navegador, sem instalar aplicativo.",
    type: "website",
    locale: "pt_BR",
    images: [],
  },
  twitter: {
    card: "summary",
    title: "Consulta médica por vídeo | BION",
    description:
      "Agende sua consulta médica por vídeo com a BION. Escolha o médico e o horário e converse pelo navegador, sem instalar aplicativo.",
    images: [],
  },
};

export default function LayoutConsultaVideo({ children }: { children: React.ReactNode }) {
  return children;
}
