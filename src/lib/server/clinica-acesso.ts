import "server-only";
import { db } from "@/lib/db";
import { exigirPapel, type UsuarioSessao } from "@/lib/server/auth";
import { cifrarIdentificacao, decifrarIdentificacao, hashCpf } from "@/lib/server/cofre";
import { mascararCpfLgpd } from "@/lib/server/lgpd";

export type ContextoClinica = {
  usuario: UsuarioSessao;
  vinculo: {
    id: string;
    papel: string;
    ativo: boolean;
  };
  clinica: {
    id: string;
    nome: string;
    cnpj: string;
    status: string;
    modoCobranca: string;
  };
};

/**
 * Exige sessão válida com papel CLINICA, vínculo ativo em UsuarioClinica
 * e clínica com status "ativa". Rejeita com 403 caso contrário.
 */
export async function exigirUsuarioClinica(): Promise<ContextoClinica> {
  const usuario = await exigirPapel("CLINICA");
  const vinculo = await db.usuarioClinica.findFirst({
    where: { userId: usuario.id, ativo: true },
    orderBy: { criadoEm: "asc" },
    include: {
      clinica: {
        select: {
          id: true,
          nome: true,
          cnpj: true,
          status: true,
          modoCobranca: true,
        },
      },
    },
  });

  if (!vinculo) {
    const err = new Error("Nenhuma clínica ativa vinculada a esta conta.") as Error & { status?: number };
    err.status = 403;
    throw err;
  }

  if (vinculo.clinica.status !== "ativa") {
    const err = new Error("Esta clínica está suspensa. Entre em contato com a BION.") as Error & { status?: number };
    err.status = 403;
    throw err;
  }

  return {
    usuario,
    vinculo: { id: vinculo.id, papel: vinculo.papel, ativo: vinculo.ativo },
    clinica: vinculo.clinica,
  };
}

function aadPacienteClinica(clinicaId: string): string {
  return `clinica:${clinicaId}`;
}

/** Cifra o CPF do paciente da clínica com AES-256-GCM (BION_COFRE_CHAVE) e calcula o HMAC. */
export function protegerCpfPacienteClinica(
  clinicaId: string,
  dados: { nome: string; cpfDigitos: string; dataNascimento: string },
): { cpfCifrado: string; cpfHash: string } {
  const cpfHash = hashCpf(dados.cpfDigitos);
  if (!cpfHash) {
    const err = new Error("CPF inválido para proteção criptográfica.") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const cpfCifrado = cifrarIdentificacao(aadPacienteClinica(clinicaId), {
    nome: dados.nome,
    cpf: dados.cpfDigitos,
    dataNascimento: dados.dataNascimento,
  });
  return { cpfCifrado, cpfHash };
}

/** Decifra apenas para exibir o CPF mascarado (LGPD). Nunca expõe CPF em claro. */
export function mascararCpfPacienteClinica(clinicaId: string, cpfCifrado: string): string {
  try {
    const claro = decifrarIdentificacao(aadPacienteClinica(clinicaId), cpfCifrado);
    return mascararCpfLgpd(claro.cpf);
  } catch {
    return "•••.•••.•••-••";
  }
}
