import "server-only";
import { cifrarIdentificacao, decifrarIdentificacao, hashCpf } from "@/lib/server/cofre";

/**
 * Captadores (PR 4) — proteção do CPF do paciente sem conta (PacienteSemConta).
 * Mesmo padrão do repo: cpfHash = HMAC-SHA256 dos 11 dígitos (busca/vínculo);
 * cpfCifrado = AES-256-GCM do cofre (BION_COFRE_CHAVE).
 *
 * O AAD é fixo ("paciente-sem-conta") porque o registro é ÚNICO por CPF na
 * plataforma (PacienteSemConta.cpfHash @unique) e pode ser usado por captadores
 * diferentes ao longo do tempo — amarrar ao captador impediria reutilizar o
 * mesmo registro depois que o vínculo de 12 meses expirar.
 */
const AAD_PACIENTE_SEM_CONTA = "paciente-sem-conta";

export function protegerCpfPacienteSemConta(dados: {
  nomeCompleto: string;
  cpfDigitos: string;
  dataNascimento: string;
}): { cpfCifrado: string; cpfHash: string; cpfUltimos4: string } {
  const cpfHash = hashCpf(dados.cpfDigitos);
  if (!cpfHash) {
    const err = new Error("CPF inválido para proteção criptográfica.") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const cpfCifrado = cifrarIdentificacao(AAD_PACIENTE_SEM_CONTA, {
    nome: dados.nomeCompleto,
    cpf: dados.cpfDigitos,
    dataNascimento: dados.dataNascimento,
  });
  return { cpfCifrado, cpfHash, cpfUltimos4: dados.cpfDigitos.slice(-4) };
}

/** CPF do paciente sem conta, só para a via impressa da receita/atestado dele. null se não der para ler. */
export function cpfDoPacienteSemConta(cpfCifrado: string): string | null {
  try {
    return decifrarIdentificacao(AAD_PACIENTE_SEM_CONTA, cpfCifrado).cpf || null;
  } catch {
    return null;
  }
}
