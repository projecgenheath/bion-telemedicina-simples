import { NextResponse, type NextRequest } from "next/server";
import { ERRO_ACESSO_BLOQUEADO, ERRO_ACESSO_NEUTRO, formatoTokenValido, lerDadosAcesso } from "@/lib/acesso-paciente-link";
import {
  gravarCookieSessao,
  registrarTentativaRecusada,
  rotaDoLink,
  validarAcessoPaciente,
} from "@/lib/server/acesso-paciente-link";
import { exigirChaveCofre } from "@/lib/server/cofre";
import { lerCorpoJson } from "@/lib/server/http";
import { limitarAsync, obterIp, resposta429 } from "@/lib/server/rate-limit";
import { verificarTurnstile } from "@/lib/server/turnstile";

export const dynamic = "force-dynamic";

/**
 * POST /api/c/[token]/validar { cpf, dataNascimento, turnstileToken }
 * Única rota /api/c/* sem sessão. 200 grava o cookie httpOnly da consulta.
 *   401 — neutro: link inexistente/vencido/revogado, CPF ou data errados;
 *   429 — 5 erros (30 min); 403 — Turnstile recusado; 503 — Turnstile sem
 *   configuração em produção ou fora do ar (fail-closed).
 */
export const POST = rotaDoLink<NextRequest>(async (req, { token }) => {
  const ip = obterIp(req);
  const freio = await limitarAsync(`c-validar:${ip}`, 60, 60_000);
  if (!freio.permitido) return resposta429(freio.restanteSeg);

  const dados = lerDadosAcesso(await lerCorpoJson(req));
  if (!dados) {
    return NextResponse.json({ erro: "Informe o CPF com 11 dígitos e a data de nascimento." }, { status: 400 });
  }
  exigirChaveCofre();

  const robo = await verificarTurnstile(dados.turnstileToken, ip === "desconhecido" ? null : ip);
  if (robo === "nao_configurado" || robo === "indisponivel") {
    if (robo === "nao_configurado") console.error("[acesso-link] Turnstile sem configuração em produção: acesso recusado");
    return NextResponse.json(
      { erro: "Acesso temporariamente indisponível. Tente novamente mais tarde.", codigo: `turnstile_${robo}` },
      { status: 503 },
    );
  }
  if (robo === "invalido") {
    await registrarTentativaRecusada(dados.cpfDigitos, ip, "turnstile_invalido");
    return NextResponse.json(
      { erro: "Confirme a verificação de segurança e tente novamente.", codigo: "turnstile_invalido" },
      { status: 403 },
    );
  }

  // Token fora do formato segue o mesmo caminho (não existe no banco → 401 neutro).
  const r = await validarAcessoPaciente({
    token: formatoTokenValido(token) ? token : "",
    dados,
    ip,
    userAgent: req.headers.get("user-agent"),
  });
  if (r.tipo === "bloqueado") {
    return resposta429(Math.ceil((r.ate.getTime() - Date.now()) / 1000), ERRO_ACESSO_BLOQUEADO);
  }
  if (r.tipo === "negado") return NextResponse.json({ erro: ERRO_ACESSO_NEUTRO }, { status: 401 });

  const res = NextResponse.json({ ok: true });
  gravarCookieSessao(res, r.tokenSessao, r.expiraEm);
  return res;
});
