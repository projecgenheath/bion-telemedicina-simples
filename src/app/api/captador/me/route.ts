import { NextResponse } from "next/server";
import { falha } from "@/lib/server/http";
import { mascararCpfCaptador, obterContextoCaptador } from "@/lib/server/captador-acesso";
import { captadorPodeAgendar } from "@/lib/captadores-modelo";

/**
 * GET /api/captador/me — retorna o estado real do cadastro do captador logado.
 * Exige sessão com papel CAPTADOR. Nunca expõe cpfCifrado nem cpfHash.
 */
export async function GET() {
  try {
    const { usuario, perfil } = await obterContextoCaptador();

    return NextResponse.json(
      {
        usuario: {
          id: usuario.id,
          nome: usuario.nome,
          email: usuario.email,
        },
        perfil: {
          id: perfil.id,
          status: perfil.status,
          slug: perfil.slug,
          nomeExibicao: perfil.nomeExibicao,
          telefoneContato: perfil.telefoneContato,
          cpfMascarado: mascararCpfCaptador(perfil.usuarioId, perfil.cpfCifrado),
          tipoChavePix: perfil.tipoChavePix,
          chavePix: perfil.chavePix,
          motivoStatus: perfil.motivoStatus,
          aprovadoEm: perfil.aprovadoEm,
          rejeitadoEm: perfil.rejeitadoEm,
          suspensoEm: perfil.suspensoEm,
          criadoEm: perfil.criadoEm,
        },
        podeAgendar: captadorPodeAgendar(perfil.status),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (erro) {
    return falha(erro);
  }
}
