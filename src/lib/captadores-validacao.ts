/**
 * Captadores (PR 3) — validação pura do cadastro público e das transições
 * de aprovação no painel do administrador.
 *
 * Módulo isomórfico (sem banco, sem "server-only"), reutilizado pelo formulário
 * público (/captador/cadastro), pela API POST /api/captador/cadastro e pela
 * API PATCH /api/admin/captadores/[id].
 */

import { validarEmail, validarNome } from "@/lib/cadastro/regras";
import { validarCnpj } from "@/lib/cnpj";
import { validarSenhaForte } from "@/lib/senha-forte";
import { validarCpf, validarTelefone } from "@/lib/server/validar-perfil";
import {
  slugCaptadorDoNome,
  slugCaptadorValido,
  STATUS_PERFIL_CAPTADOR,
  type StatusPerfilCaptador,
} from "@/lib/captadores-modelo";

export type TipoChavePixCaptador = "cpf" | "cnpj" | "email" | "telefone" | "aleatoria";

export const TIPOS_CHAVE_PIX_CAPTADOR: readonly TipoChavePixCaptador[] = [
  "cpf",
  "cnpj",
  "email",
  "telefone",
  "aleatoria",
];

export const ROTULOS_TIPO_PIX_CAPTADOR: Record<TipoChavePixCaptador, string> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "E-mail",
  telefone: "Telefone",
  aleatoria: "Chave aleatória",
};

export type AcaoAdminCaptador = "aprovar" | "rejeitar" | "suspender" | "reativar";

export const ACOES_ADMIN_CAPTADOR: readonly AcaoAdminCaptador[] = [
  "aprovar",
  "rejeitar",
  "suspender",
  "reativar",
];

export type DadosCadastroCaptadorValidados = {
  nome: string;
  email: string;
  senha: string;
  cpfFormatado: string;
  cpfDigitos: string;
  telefoneContato: string;
  slug: string;
  tipoChavePix: TipoChavePixCaptador | null;
  chavePix: string | null;
};

export type ResultadoValidacaoCaptador<T> =
  | { ok: true; valor: T }
  | { ok: false; erro: string; campo?: string };

function textoLimpo(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F]/g, "").trim() : "";
}

export function ehStatusPerfilCaptador(v: unknown): v is StatusPerfilCaptador {
  return typeof v === "string" && (STATUS_PERFIL_CAPTADOR as readonly string[]).includes(v);
}

export function ehTipoChavePixCaptador(v: unknown): v is TipoChavePixCaptador {
  return typeof v === "string" && (TIPOS_CHAVE_PIX_CAPTADOR as readonly string[]).includes(v);
}

export function ehAcaoAdminCaptador(v: unknown): v is AcaoAdminCaptador {
  return typeof v === "string" && (ACOES_ADMIN_CAPTADOR as readonly string[]).includes(v);
}

export function normalizarSlugCaptador(entrada: string): string {
  return entrada
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
}

function validarChavePix(
  tipoRaw: unknown,
  chaveRaw: unknown,
): ResultadoValidacaoCaptador<{ tipoChavePix: TipoChavePixCaptador | null; chavePix: string | null }> {
  const tipoTxt = textoLimpo(tipoRaw).toLowerCase();
  const chaveTxt = textoLimpo(chaveRaw);

  if (!tipoTxt && !chaveTxt) {
    return { ok: true, valor: { tipoChavePix: null, chavePix: null } };
  }
  if (!tipoTxt) {
    return { ok: false, campo: "tipoChavePix", erro: "Selecione o tipo da chave PIX." };
  }
  if (!ehTipoChavePixCaptador(tipoTxt)) {
    return { ok: false, campo: "tipoChavePix", erro: "Tipo de chave PIX inválido." };
  }
  if (!chaveTxt) {
    return { ok: false, campo: "chavePix", erro: "Informe a chave PIX correspondente ao tipo escolhido." };
  }
  if (chaveTxt.length > 140) {
    return { ok: false, campo: "chavePix", erro: "A chave PIX deve ter no máximo 140 caracteres." };
  }

  if (tipoTxt === "cpf") {
    const r = validarCpf(chaveTxt);
    if (!r.ok || !r.valor) {
      return { ok: false, campo: "chavePix", erro: "Chave PIX (CPF) inválida." };
    }
    return { ok: true, valor: { tipoChavePix: "cpf", chavePix: r.valor } };
  }

  if (tipoTxt === "cnpj") {
    const r = validarCnpj(chaveTxt);
    if (!r.ok) {
      return { ok: false, campo: "chavePix", erro: "Chave PIX (CNPJ) inválida." };
    }
    return { ok: true, valor: { tipoChavePix: "cnpj", chavePix: r.formatado } };
  }

  if (tipoTxt === "email") {
    const r = validarEmail(chaveTxt);
    if (!r.ok) {
      return { ok: false, campo: "chavePix", erro: "Chave PIX (e-mail) inválida." };
    }
    return { ok: true, valor: { tipoChavePix: "email", chavePix: r.valor } };
  }

  if (tipoTxt === "telefone") {
    const r = validarTelefone(chaveTxt);
    if (!r.ok || !r.valor) {
      return { ok: false, campo: "chavePix", erro: "Chave PIX (telefone) inválida. Use DDD + número." };
    }
    return { ok: true, valor: { tipoChavePix: "telefone", chavePix: r.valor } };
  }

  if (chaveTxt.length < 10) {
    return { ok: false, campo: "chavePix", erro: "Informe a chave aleatória completa." };
  }
  return { ok: true, valor: { tipoChavePix: "aleatoria", chavePix: chaveTxt } };
}

/** Valida todos os campos do formulário/API de cadastro público do captador. */
export function validarCadastroCaptador(
  entrada: Record<string, unknown>,
): ResultadoValidacaoCaptador<DadosCadastroCaptadorValidados> {
  const rn = validarNome(entrada.nome);
  if (!rn.ok) return { ok: false, campo: "nome", erro: rn.erro };

  const re = validarEmail(entrada.email);
  if (!re.ok) return { ok: false, campo: "email", erro: re.erro };

  const senha = typeof entrada.senha === "string" ? entrada.senha : "";
  const erroSenha = validarSenhaForte(senha);
  if (erroSenha) return { ok: false, campo: "senha", erro: erroSenha };

  const rCpf = validarCpf(entrada.cpf);
  if (!rCpf.ok || !rCpf.valor) {
    return { ok: false, campo: "cpf", erro: rCpf.ok ? "Informe o CPF." : rCpf.erro };
  }
  const cpfDigitos = rCpf.valor.replace(/\D/g, "");

  const rTel = validarTelefone(entrada.telefoneContato ?? entrada.telefone ?? "");
  if (!rTel.ok || !rTel.valor) {
    return {
      ok: false,
      campo: "telefoneContato",
      erro: rTel.ok ? "Informe o telefone de contato com DDD." : rTel.erro,
    };
  }

  const slugBruto = textoLimpo(entrada.slug);
  const slugCandidato = slugBruto ? normalizarSlugCaptador(slugBruto) : slugCaptadorDoNome(rn.valor);
  if (!slugCaptadorValido(slugCandidato)) {
    return {
      ok: false,
      campo: "slug",
      erro: "Identificador (slug) inválido. Use de 3 a 50 caracteres com letras minúsculas, números e hífen (sem hífen nas pontas).",
    };
  }

  const rPix = validarChavePix(entrada.tipoChavePix, entrada.chavePix);
  if (!rPix.ok) return rPix;

  return {
    ok: true,
    valor: {
      nome: rn.valor,
      email: re.valor,
      senha,
      cpfFormatado: rCpf.valor,
      cpfDigitos,
      telefoneContato: rTel.valor,
      slug: slugCandidato,
      tipoChavePix: rPix.valor.tipoChavePix,
      chavePix: rPix.valor.chavePix,
    },
  };
}

/**
 * Regras de transição de status do PerfilCaptador pelo administrador:
 * - aprovar:   pendente → aprovado
 * - rejeitar:  pendente → rejeitado (motivo obrigatório)
 * - suspender: aprovado → suspenso  (motivo obrigatório)
 * - reativar:  suspenso | rejeitado → aprovado
 */
export function proximoStatusAdminCaptador(
  statusAtual: string,
  acao: unknown,
  motivoBruto?: unknown,
): ResultadoValidacaoCaptador<{ novoStatus: StatusPerfilCaptador; motivoStatus: string | null }> {
  if (!ehStatusPerfilCaptador(statusAtual)) {
    return { ok: false, erro: "Status atual do captador desconhecido." };
  }
  if (!ehAcaoAdminCaptador(acao)) {
    return { ok: false, campo: "acao", erro: "Ação inválida. Use aprovar, rejeitar, suspender ou reativar." };
  }

  const motivo = textoLimpo(motivoBruto);
  if (motivo.length > 500) {
    return { ok: false, campo: "motivo", erro: "O motivo deve ter no máximo 500 caracteres." };
  }

  if (acao === "aprovar") {
    if (statusAtual !== "pendente") {
      return { ok: false, erro: "Apenas cadastros pendentes podem ser aprovados." };
    }
    return { ok: true, valor: { novoStatus: "aprovado", motivoStatus: null } };
  }

  if (acao === "rejeitar") {
    if (statusAtual !== "pendente") {
      return { ok: false, erro: "Apenas cadastros pendentes podem ser rejeitados." };
    }
    if (motivo.length < 5) {
      return { ok: false, campo: "motivo", erro: "Informe o motivo da rejeição (mínimo de 5 caracteres)." };
    }
    return { ok: true, valor: { novoStatus: "rejeitado", motivoStatus: motivo } };
  }

  if (acao === "suspender") {
    if (statusAtual !== "aprovado") {
      return { ok: false, erro: "Apenas captadores aprovados podem ser suspensos." };
    }
    if (motivo.length < 5) {
      return { ok: false, campo: "motivo", erro: "Informe o motivo da suspensão (mínimo de 5 caracteres)." };
    }
    return { ok: true, valor: { novoStatus: "suspenso", motivoStatus: motivo } };
  }

  // reativar
  if (statusAtual !== "suspenso" && statusAtual !== "rejeitado") {
    return { ok: false, erro: "Apenas captadores suspensos ou rejeitados podem ser reativados." };
  }
  return { ok: true, valor: { novoStatus: "aprovado", motivoStatus: null } };
}

/** Mensagem amigável de bloqueio quando um captador não aprovado tenta operar. */
export function erroStatusCaptadorNaoAprovado(status: string): string {
  if (status === "pendente") {
    return "Seu cadastro de captador ainda está em análise. Aguarde a aprovação da equipe BION para agendar pacientes.";
  }
  if (status === "rejeitado") {
    return "Seu cadastro de captador não foi aprovado. Entre em contato com a equipe BION para mais informações.";
  }
  if (status === "suspenso") {
    return "Seu acesso de captador está temporariamente suspenso. Fale com a equipe BION.";
  }
  return "Acesso de captador indisponível para agendamento.";
}
