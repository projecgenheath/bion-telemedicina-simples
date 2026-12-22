import type { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/server/auth";
import { falha } from "@/lib/server/http";
import { usuarioDoPacienteNaConsulta } from "@/lib/server/sessao-paciente-cpf";
import { salaGet, salaPost } from "@/lib/server/sala-teleconsulta";

type Ctx = { params: Promise<{ consultaId: string }> };

/** Sala da teleconsulta para quem tem login (médico e paciente). Regras em lib/server/sala-teleconsulta.ts. */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const usuario = await exigirSessao();
    return await salaGet(req, (await params).consultaId, await usuarioDoPacienteNaConsulta(usuario, (await params).consultaId));
  } catch (erro) {
    return falha(erro);
  }
}

export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const usuario = await exigirSessao();
    return await salaPost(req, (await params).consultaId, await usuarioDoPacienteNaConsulta(usuario, (await params).consultaId));
  } catch (erro) {
    return falha(erro);
  }
}
