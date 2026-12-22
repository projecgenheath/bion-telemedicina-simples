import "server-only";
import { db } from "@/lib/db";
import { exigirPapel, type UsuarioSessao } from "@/lib/server/auth";
import { cifrarIdentificacao, decifrarIdentificacao, hashCpf } from "@/lib/server/cofre";
import { mascararCpfLgpd } from "@/lib/server/lgpd";
import { captadorPodeAgendar, type StatusPerfilCaptador } from "@/lib/captadores-modelo";
import { erroStatusCaptadorNaoAprovado } from "@/lib/captadores-validacao";

export type PerfilCaptadorResumo = {
  id: string;
  usuarioId: string;
  status: StatusPerfilCaptador;
  slug: string;
  nomeExibicao: string;
  telefoneContato: string | null;
  cpfCifrado: string | null;
  tipoChavePix: string | null;
  chavePix: string | null;
  motivoStatus: string | null;
  aprovadoEm: Date | null;
  rejeitadoEm: Date | null;
  suspensoEm: Date | null;
  criadoEm: Date;
};

export type ContextoCaptador = {
  usuario: UsuarioSessao;
  perfil: PerfilCaptadorResumo;
};

function aadPerfilCaptador(usuarioId: string): string {
  return `captador:${usuarioId}`;
}

/** Cifra o CPF do captador com AES-256-GCM (BION_COFRE_CHAVE) e calcula o HMAC-SHA256. */
export function protegerCpfCaptador(
  usuarioId: string,
  dados: { nome: string; cpfDigitos: string },
): { cpfCifrado: string; cpfHash: string } {
  const cpfHash = hashCpf(dados.cpfDigitos);
  if (!cpfHash) {
    const err = new Error("CPF inválido para proteção criptográfica.") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const cpfCifrado = cifrarIdentificacao(aadPerfilCaptador(usuarioId), {
    nome: dados.nome,
    cpf: dados.cpfDigitos,
    dataNascimento: null,
  });
  return { cpfCifrado, cpfHash };
}

/** Decifra apenas para exibir o CPF mascarado (LGPD). Nunca expõe CPF em claro. */
export function mascararCpfCaptador(usuarioId: string, cpfCifrado: string | null | undefined): string {
  if (!cpfCifrado) return "—";
  try {
    const claro = decifrarIdentificacao(aadPerfilCaptador(usuarioId), cpfCifrado);
    return mascararCpfLgpd(claro.cpf) || "•••.•••.•••-••";
  } catch {
    return "•••.•••.•••-••";
  }
}

/** Valida que o perfil do captador está aprovado (lança 403 caso contrário). */
export function validarPerfilCaptadorAprovado(perfil: Pick<PerfilCaptadorResumo, "status">): void {
  if (!captadorPodeAgendar(perfil.status)) {
    const err = new Error(erroStatusCaptadorNaoAprovado(perfil.status)) as Error & { status?: number };
    err.status = 403;
    throw err;
  }
}

/**
 * Exige sessão válida com papel CAPTADOR e PerfilCaptador existente.
 * Usado por /api/captador/me (mostra pendente/rejeitado/suspenso/aprovado).
 */
export async function obterContextoCaptador(): Promise<ContextoCaptador> {
  const usuario = await exigirPapel("CAPTADOR");
  const perfil = await db.perfilCaptador.findUnique({
    where: { usuarioId: usuario.id },
    select: {
      id: true,
      usuarioId: true,
      status: true,
      slug: true,
      nomeExibicao: true,
      telefoneContato: true,
      cpfCifrado: true,
      tipoChavePix: true,
      chavePix: true,
      motivoStatus: true,
      aprovadoEm: true,
      rejeitadoEm: true,
      suspensoEm: true,
      criadoEm: true,
    },
  });

  if (!perfil) {
    const err = new Error("Perfil de captador não encontrado para esta conta.") as Error & { status?: number };
    err.status = 403;
    throw err;
  }

  return {
    usuario,
    perfil: {
      ...perfil,
      status: perfil.status as StatusPerfilCaptador,
    },
  };
}

/**
 * Guarda reutilizável para endpoints de operação/agendamento do captador (PR 4+):
 * exige sessão CAPTADOR + PerfilCaptador com status === "aprovado".
 * Captador pendente, rejeitado ou suspenso recebe 403.
 */
export async function exigirCaptadorAprovado(): Promise<ContextoCaptador> {
  const ctx = await obterContextoCaptador();
  validarPerfilCaptadorAprovado(ctx.perfil);
  return ctx;
}
