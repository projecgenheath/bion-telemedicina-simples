import { exigirSessao } from "@/lib/server/auth";
import { falha } from "@/lib/server/http";
import { usuarioDoPacienteNaConsulta } from "@/lib/server/sessao-paciente-cpf";
import { iceDaSala } from "@/lib/server/ice-sala";

/** ICE servers da chamada para quem tem login. Regras em lib/server/ice-sala.ts. */
export async function GET(_req: Request, { params }: { params: Promise<{ consultaId: string }> }) {
  try {
    const usuario = await exigirSessao();
    const { consultaId } = await params;
    return await iceDaSala(consultaId, await usuarioDoPacienteNaConsulta(usuario, consultaId));
  } catch (erro) {
    return falha(erro);
  }
}
