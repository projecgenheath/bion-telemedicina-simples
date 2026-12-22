import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const COOKIE_SESSAO = "bion_sessao";
// Sessão do paciente por CPF + nascimento: vale como sessão de PACIENTE nas rotas
// do app; cada rota confere o cookie no banco e o papel (sempre PACIENTE).
const COOKIE_SESSAO_PORTAL = "bion_paciente_portal";

const PUBLICOS: readonly string[] = [
  "/api/auth/login",
  "/api/auth/registro",
  "/api/auth/registro-medico", // cadastro público do médico (nasce "pendente")
  "/api/captador/cadastro", // cadastro público do captador (nasce "pendente"); /api/captador/me continua exigindo sessão
  "/api/auth/provedores", // só diz se o login com Google está ligado
  "/api/auth/redefinir-senha", // pedido público de link; o /confirmar exige sessão + cookie de recuperação na própria rota
  "/api/cep", // busca de CEP do cadastro (ViaCEP), com limite por IP
  "/api/auth/sessao",
  "/api/auth/logout",
  "/api/pagamentos/webhook",
  "/api/pagamentos/stripe/webhook", // protegido pela assinatura do Stripe (STRIPE_WEBHOOK_SECRET)
  "/api/stripe/webhook-connect", // eventos das contas Connect; protegido pela assinatura (STRIPE_WEBHOOK_SECRET_CONNECT)
  "/api/cron/fechar-repasses", // protegido pelo Bearer CRON_SECRET na própria rota
  "/api/cron/toque", // idem (pg_cron + pg_net a cada minuto)
  "/api/cron/lembretes", // idem (pg_cron + pg_net a cada minuto)
  "/api/cron/espera-medico", // idem (pg_cron a cada minuto)
  "/api/cron/descarte-retencao", // idem (cron da Vercel, 03:00 em SP)
  "/api/cron/lgpd-pendencias", // idem (cron da Vercel, 04:00 em SP; pendências LGPD de Auth/Storage/desban)
  "/api/cron/reembolsos-stripe", // idem (cron da Vercel, diário 05:00 em SP; protegido pelo Bearer CRON_SECRET)
  "/api/cron/emails", // lembrete 24 h do médico e aviso 30 min da consulta; Bearer CRON_SECRET
  "/api/publico", // perfil público compartilhável /p/[id] — dados já públicos de médicos ativos
  "/c", // página do paciente sem conta pelo link/QR Code /c/<token> (a página não expõe nada sem validar)
  "/api/c", // idem: só /validar é aberta; o resto exige o cookie httpOnly da SessaoPacienteCpf na própria rota
  "/meu-acesso", // portal do paciente por CPF (a página não expõe nada sem o cookie da sessão)
  "/api/paciente-cpf", // idem: só /entrar é aberta; o resto exige o cookie httpOnly do portal na própria rota
  "/api/visitas", // contador de visita da landing: público de propósito, porque quem chega do anúncio ainda não tem sessão
];

function ehPublico(pathname: string): boolean {
  if (pathname === "/api" || pathname === "/api/") return true;
  return PUBLICOS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

/** Rotas públicas que NUNCA usam a sessão do Supabase: não vale gastar
 *  CPU (e uma ida ao Supabase Auth) renovando cookie. Os crons rodam a cada
 *  minuto via pg_cron, 24 h por dia. /api/auth/* fica de fora: precisa da
 *  renovação de cookie. */
const PUBLICOS_SEM_SESSAO: readonly string[] = [
  "/api/cron/",
  "/api/pagamentos/webhook",
  "/api/pagamentos/stripe/webhook",
  "/api/stripe/webhook-connect",
  "/api/cep",
  "/api/publico",
  "/c",
  "/api/c",
  "/meu-acesso",
  "/api/paciente-cpf",
  "/api/visitas",
];

function dispensaSessao(pathname: string): boolean {
  if (!ehPublico(pathname)) return false;
  return PUBLICOS_SEM_SESSAO.some((p) =>
    p.endsWith("/") ? pathname.startsWith(p) : pathname === p || pathname.startsWith(p + "/"),
  );
}

export async function proxy(req: NextRequest) {
  if (dispensaSessao(req.nextUrl.pathname)) {
    return NextResponse.next({ request: { headers: req.headers } });
  }
  let response = NextResponse.next({ request: { headers: req.headers } });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  let temSessaoSupabase = false;
  if (url && key) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
          response = NextResponse.next({ request: { headers: req.headers } });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    });
    const { data } = await supabase.auth.getUser();
    temSessaoSupabase = !!data.user;
  }

  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api") && !ehPublico(pathname)) {
    const legado = req.cookies.get(COOKIE_SESSAO)?.value;
    const portalCpf = req.cookies.get(COOKIE_SESSAO_PORTAL)?.value;
    if (!temSessaoSupabase && !legado && !portalCpf) {
      return NextResponse.json({ erro: "Não autenticado" }, { status: 401 });
    }
  }

  return response;
}

export const config = {
  matcher: ["/api/:path*"],
};
