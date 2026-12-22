import { NextResponse } from "next/server";
import { encerrarSessaoPortal, rotaDoPortal } from "@/lib/server/acesso-paciente-portal";

export const dynamic = "force-dynamic";

/** POST /api/paciente-cpf/sair — revoga a sessão no banco e apaga o cookie. */
export const POST = rotaDoPortal(async () => {
  const res = NextResponse.json({ ok: true });
  await encerrarSessaoPortal(res);
  return res;
});
