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
      // Google: domínios do guia oficial de CSP (tag-platform/security/guides/csp),
      // só para a Google tag, a coleta do GA4 e a conversão do Google Ads.
      // challenges.cloudflare.com: verificação antirrobô da aba do paciente em /entrar.
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://js.stripe.com https://*.js.stripe.com https://connect.facebook.net https://www.googletagmanager.com https://www.googleadservices.com https://www.google.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.stripe.com https://www.facebook.com https://*.facebook.com https://www.googletagmanager.com https://*.google-analytics.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      "connect-src 'self' ws: wss: https://challenges.cloudflare.com https://api.stripe.com https://checkout.stripe.com https://www.facebook.com https://graph.facebook.com https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com",
      "frame-src https://challenges.cloudflare.com https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://checkout.stripe.com",
      "worker-src 'self' blob:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

/**
 * /c/* (link) e /meu-acesso (portal por CPF): dado de saúde do paciente sem login. CSP própria, sem
 * Meta, Google, analytics nem Stripe: mesmo que um pixel fosse montado por
 * engano, o navegador bloquearia. Só entra o Turnstile da Cloudflare.
 */
const cabecalhosAcessoPaciente = [
  { key: "Cache-Control", value: "no-store" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"} https://challenges.cloudflare.com`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      "connect-src 'self' https://challenges.cloudflare.com",
      "frame-src https://challenges.cloudflare.com",
      "worker-src 'self' blob:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

/**
 * /entrar (CPF e data de nascimento): a política geral sem Meta nem Google. O
 * resto fica, porque o app abre a partir daqui sem trocar de documento.
 */
const RASTREADORES = /facebook|google|doubleclick/;
const cabecalhosEntrar = cabecalhosSeguranca
  .filter((h) => h.key === "Content-Security-Policy")
  .map((h) => ({
    key: h.key,
    value: h.value
      .split(";")
      .map((diretiva) => diretiva.trim().split(/\s+/).filter((v) => !RASTREADORES.test(v)).join(" "))
      .join("; "),
  }));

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
      // Depois da regra geral: para a mesma chave, vale a última.
      { source: "/c/:path*", headers: cabecalhosAcessoPaciente },
      { source: "/api/c/:path*", headers: cabecalhosAcessoPaciente },
      { source: "/meu-acesso/:path*", headers: cabecalhosAcessoPaciente },
      { source: "/api/paciente-cpf/:path*", headers: cabecalhosAcessoPaciente },
      { source: "/entrar/:path*", headers: cabecalhosEntrar },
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
