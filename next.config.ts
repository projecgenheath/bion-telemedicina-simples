import type { NextConfig } from "next";

/**
 * P1 (2026-09) — Headers de segurança globais.
 *
 * - X-Frame-Options DENY + CSP frame-ancestors 'none': fecha o vetor de
 *   clickjacking (a teleconsulta/paneis não podem mais ser embutidas em
 *   iframes de terceiros).
 * - Permissions-Policy: câmera e microfone só para a própria origem
 *   (necessário ao WebRTC da teleconsulta); geolocalização e afins bloqueados.
 * - CSP: Next.js em dev exige 'unsafe-eval' (react-refresh) e a UI usa
 *   estilos inline ('unsafe-inline'); em build de produção o 'unsafe-eval'
 *   pode ser removido. connect-src cobre ws/wss para o sinalizador WebRTC
 *   e media-src 'blob:' para os fluxos de vídeo.
 * - HSTS: efetivo quando servido por HTTPS (Vercel/preview público).
 */
const cabecalhosSeguranca = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // js.stripe.com e o quadro do checkout: o cartão do paciente abre na
      // própria página. Sem isso o navegador bloqueia o formulário.
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://*.js.stripe.com https://connect.facebook.net",
      // Google tag (gtag.js), só depois do aceite no banner. Domínios do guia
      // oficial de CSP do Google (tag-platform/security/guides/csp).
      "https://www.googletagmanager.com",
      // Scripts de conversão do Google Ads carregados pela Google tag.
      "https://www.googleadservices.com https://www.google.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.stripe.com https://www.facebook.com https://*.facebook.com",
      // Pixels de coleta do GA4 e de conversão do Google Ads (guia de CSP do Google).
      "https://www.googletagmanager.com https://*.google-analytics.com",
      "https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      "connect-src 'self' ws: wss: https://api.stripe.com https://checkout.stripe.com https://www.facebook.com https://graph.facebook.com",
      // Coleta do GA4 e conversão do Google Ads com gclid (guia de CSP do Google).
      "https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com",
      "https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com",
      "frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://checkout.stripe.com",
      "worker-src 'self' blob:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  async headers() {
    return [
      {
        // As animações do e-mail ficam de fora: o Gmail baixa a imagem por um
        // proxy e recusa a resposta quando ela traz a política de segurança da página.
        source: "/((?!videos/).*)",
        headers: cabecalhosSeguranca,
      },
      {
        source: "/videos/:path*",
        headers: [
          ...cabecalhosSeguranca.filter((h) => h.key !== "Content-Security-Policy"),
          { key: "Cache-Control", value: "public, max-age=3600" },
        ],
      },
      // Verificação pública de documentos: fora de buscadores.
      {
        source: "/verificar/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/api/publico/verificar/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
  typescript: {
    // P1-6 da auditoria: os erros de tipo voltam a QUEBRAR o build. Esta
    // opção mascarou os três achados críticos do relatório (TS2353/TS2339
    // na AgendaSheet e no POST de consultas) e os levou a produção.
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
};

export default nextConfig;
