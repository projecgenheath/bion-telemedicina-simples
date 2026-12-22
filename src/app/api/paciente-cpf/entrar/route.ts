import { NextResponse, type NextRequest } from "next/server";
import { ERRO_ACESSO_BLOQUEADO, lerDadosAcesso } from "@/lib/acesso-paciente-link";
import { ERRO_PORTAL_NEUTRO } from "@/lib/acesso-paciente-portal";
import { registrarTentativaRecusada } from "@/lib/server/acesso-paciente-link";
import {
  gravarCookiePortal,
  lerSessaoPortal,
  ROTA_TENTATIVA_PORTAL,
  rotaDoPortal,
  validarAcessoPortal,
} from "@/lib/server/acesso-paciente-portal";
import { exigirChaveCofre } from "@/lib/server/cofre";
import { lerCorpoJson } from "@/lib/server/http";
import { limitarAsync, obterIp, resposta429 } from "@/lib/server/rate-limit";
import { chaveSiteTurnstile, turnstileFaltando, verificarTurnstile } from "@/lib/server/turnstile";

export const dynamic = "force-dynamic";

/** GET /api/paciente-cpf/entrar — o que a aba do paciente precisa para abrir (a chave do site é pública). */
export const GET = rotaDoPortal(async () =>
  NextResponse.json({
    autenticado: !!(await lerSessaoPortal()),
    chaveTurnstile: chaveSiteTurnstile(),
    indisponivel: turnstileFaltando(),
  }),
);

/**
 * POST /api/paciente-cpf/entrar { cpf, dataNascimento, turnstileToken }
 *   200 — grava o cookie httpOnly do portal;
 *   401 — neutro: CPF sem cadastro OU data errada (mesmo corpo);
 *   429 — 5 erros (30 min); 403 — Turnstile recusado; 503 — Turnstile sem
 *   configuração em produção ou fora do ar (fail-closed).
 */
export const POST = rotaDoPortal<NextRequest>(async (req) => {
  const ip = obterIp(req);
  const freio = await limitarAsync(`paciente-cpf-entrar:${ip}`, 60, 60_000);
  if (!freio.permitido) return resposta429(freio.restanteSeg);

  const dados = lerDadosAcesso(await lerCorpoJson(req));
  if (!dados) {
    return NextResponse.json({ erro: "Informe o CPF com 11 dígitos e a data de nascimento." }, { status: 400 });
  }
  exigirChaveCofre();

  const robo = await verificarTurnstile(dados.turnstileToken, ip === "desconhecido" ? null : ip);
  if (robo === "nao_configurado" || robo === "indisponivel") {
    if (robo === "nao_configurado") console.error("[portal-cpf] Turnstile sem configuração em produção: acesso recusado");
    return NextResponse.json(
      { erro: "Acesso temporariamente indisponível. Tente novamente mais tarde.", codigo: `turnstile_${robo}` },
      { status: 503 },
    );
  }
  if (robo === "invalido") {
    await registrarTentativaRecusada(dados.cpfDigitos, ip, "turnstile_invalido", ROTA_TENTATIVA_PORTAL);
    return NextResponse.json(
      { erro: "Confirme a verificação de segurança e tente novamente.", codigo: "turnstile_invalido" },
      { status: 403 },
    );
  }

  const r = await validarAcessoPortal({ dados, ip, userAgent: req.headers.get("user-agent") });
  if (r.tipo === "bloqueado") {
    return resposta429(Math.ceil((r.ate.getTime() - Date.now()) / 1000), ERRO_ACESSO_BLOQUEADO);
  }
  if (r.tipo === "negado") return NextResponse.json({ erro: ERRO_PORTAL_NEUTRO }, { status: 401 });

  const res = NextResponse.json({ ok: true });
  gravarCookiePortal(res, r.valorCookie, r.expiraEm);
  return res;
});
