import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { Rastreamento } from "@/components/bion/rastreamento/Rastreamento";
import { SCRIPT_PARAMETROS_ENTRADA } from "@/lib/aquisicao/parametros-entrada";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

// Base das URLs absolutas (imagem de compartilhamento). Sem NEXT_PUBLIC_APP_URL
// usa o domínio público do app (o mesmo do capacitor.config.ts).
const URL_BASE = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://bion-telemedicina-simples.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(URL_BASE),
  title: "BION — Consulta médica por vídeo, sem sair de casa",
  description:
    "Agende, entre na sala e faça sua consulta por vídeo, sem sair de casa. Seu histórico de consultas em um só lugar.",
  keywords: ["telemedicina", "consulta online", "BION", "saúde", "médico online"],
  // Auditoria admin 09/11: sem ícone declarado o navegador pedia
  // /favicon.ico (que não existe) e cada página registrava um 404 no console.
  icons: {
    icon: [
      // Logo novo (dez/2026): círculo com "BION" em pontos de cruz, sobre disco
      // branco para aparecer em aba clara e escura.
      { url: "/icone-simples.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "BION — Consulta médica por vídeo, sem sair de casa",
    description:
      "Agende sua consulta, fale com o médico por vídeo e receba suas orientações pelo app.",
    type: "website",
    locale: "pt_BR",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "BION — telemedicina simples, humana e segura" }],
  },
  twitter: {
    card: "summary_large_image",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#24058D",
  // Sem isto, env(safe-area-inset-*) vale 0 no iOS e o padding do notch
  // (sheet, conta, rodapé) simplesmente não existe.
  viewportFit: "cover",
  // O teclado do Android, por padrão, só encolhe a área visível: o layout
  // (100dvh, position: fixed) continua do tamanho da tela e o campo de
  // mensagem fica atrás do teclado. `resizes-content` faz o layout encolher
  // junto (Chrome 108+). Em PWA/WebView que ignora a diretiva, o
  // visualViewport cobre em TelaMensagensPaciente e ChatBion.
  interactiveWidget: "resizes-content",
};

// Aplica o tema salvo ANTES da primeira pintura para evitar flash branco (FOUC)
// e permitir que landing/login também honrem o modo escuro.
const SCRIPT_TEMA = `(function(){try{var t=localStorage.getItem("bion-tema");var e=t==="escuro"||(t===null&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(e){document.documentElement.classList.add("dark")}var d=localStorage.getItem("bion-densidade");if(d==="compacta"||d==="grande"||d==="confortavel"){document.documentElement.classList.add("densidade-"+d)}else{document.documentElement.classList.add("densidade-confortavel")}}catch(r){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
        {/* /entrar: tira `voltar`/`perfil` da URL antes de qualquer pixel ou tag. */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_PARAMETROS_ENTRADA }} />
      </head>
      <body className={`${inter.className} antialiased bg-background text-foreground`}>
        {/* FASE 2 (auditoria): BionProvider saiu daqui e agora envolve apenas
            /entrar + área autenticada — ver src/app/(bion)/layout.tsx. */}
        {children}
        {/* Medição de anúncios (LGPD): só em páginas públicas, nunca em tela
            de saúde, nunca no app nativo e só depois do consentimento. */}
        <Rastreamento />
        <Toaster position="top-center" richColors />
      </body>
    </html>
  );
}
