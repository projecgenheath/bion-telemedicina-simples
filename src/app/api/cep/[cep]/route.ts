import { NextRequest, NextResponse } from "next/server";
import { enderecoDaViaCep } from "@/lib/cadastro/regras";
import { limitarAsync, obterIp, resposta429 } from "@/lib/server/rate-limit";

/**
 * GET /api/cep/74000000 — endereço do CEP pela ViaCEP (pública, sem chave).
 * Passa pelo servidor porque a CSP do app só deixa o navegador falar com a
 * própria origem (connect-src 'self'). Público (usado no cadastro, antes do
 * login), com limite por IP. Não grava nada.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ cep: string }> }) {
  const { cep } = await ctx.params;
  const d = (cep ?? "").replace(/\D/g, "");
  if (d.length !== 8) return NextResponse.json({ erro: "CEP inválido." }, { status: 400 });
  const teto = await limitarAsync(`cep:ip:${obterIp(req)}`, 30, 60_000);
  if (!teto.permitido) return resposta429(teto.restanteSeg);
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`, {
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 86_400 },
    });
    const e = enderecoDaViaCep(r.ok ? await r.json() : null);
    if (!e) return NextResponse.json({ erro: "CEP não encontrado." }, { status: 404 });
    return NextResponse.json(e, { headers: { "Cache-Control": "public, max-age=86400" } });
  } catch {
    return NextResponse.json({ erro: "Busca de CEP indisponível." }, { status: 502 });
  }
}
