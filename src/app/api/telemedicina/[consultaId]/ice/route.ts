import { exigirSessao } from "@/lib/server/auth";
import { falha } from "@/lib/server/http";
import { iceDaSala } from "@/lib/server/ice-sala";

/** ICE servers da chamada para quem tem login. Regras em lib/server/ice-sala.ts. */
export async function GET(_req: Request, { params }: { params: Promise<{ consultaId: string }> }) {
  try {
    const usuario = await exigirSessao();
    return await iceDaSala((await params).consultaId, usuario);
  } catch (erro) {
    return falha(erro);
  }
}
