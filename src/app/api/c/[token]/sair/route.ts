import { NextResponse } from "next/server";
import { encerrarSessaoPaciente, rotaDoLink } from "@/lib/server/acesso-paciente-link";

export const dynamic = "force-dynamic";

/** POST /api/c/[token]/sair — revoga a sessão no banco e apaga o cookie. */
export const POST = rotaDoLink(async () => {
  const res = NextResponse.json({ ok: true });
  await encerrarSessaoPaciente(res);
  return res;
});
