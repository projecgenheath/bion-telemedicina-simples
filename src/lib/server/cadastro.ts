import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { chaveCrm, type DadosCadastroMedico, type DadosCadastroPaciente } from "@/lib/cadastro/regras";
import type { AceiteValidado } from "@/lib/aceite-termos";
import { gravarAceiteCadastro, type LinhasAceite } from "@/lib/server/aceite-termos";
import { registrarAudit } from "@/lib/server/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Cadastro completo (dez/2026): criação de conta de PACIENTE e de MÉDICO numa
 * transação só (usuário + perfil + aceite dos termos), usada pelo cadastro
 * por e-mail (/api/auth/registro, /api/auth/registro-medico) e pelo fim do
 * cadastro com Google (/api/auth/completar-cadastro).
 */

/**
 * B3: mesma resposta genérica para e-mail, CPF ou CRM repetido (não confirma
 * a um visitante anônimo que o dado tem conta na BION).
 */
export const ERRO_CADASTRO_GENERICO =
  "Não foi possível concluir o cadastro com os dados informados. Se você já tem uma conta, faça login; se o problema continuar, fale com o suporte.";

export function dadosPerfilPaciente(d: DadosCadastroPaciente) {
  return {
    cpf: d.cpf,
    dataNascimento: d.dataNascimento,
    idade: d.idade,
    genero: d.genero,
    telefone: d.telefone,
    convenio: d.convenio,
    alergias: d.alergias,
    cep: d.endereco.cep,
    logradouro: d.endereco.logradouro,
    numero: d.endereco.numero,
    complemento: d.endereco.complemento,
    bairro: d.endereco.bairro,
    cidade: d.endereco.cidade,
    uf: d.endereco.uf,
  };
}

/** CPF já usado por OUTRO médico (com ou sem máscara). */
export async function cpfEmUsoPorOutroMedico(cpfFormatado: string): Promise<boolean> {
  if (!cpfFormatado) return false;
  const digitos = cpfFormatado.replace(/\D/g, "");
  const outro = await db.perfilMedico.findFirst({
    where: { cpf: { in: [cpfFormatado, digitos] } },
    select: { id: true },
  });
  return outro !== null;
}

/** CRM + UF já cadastrado (compara "12345/GO" em qualquer formato salvo). */
export async function crmEmUso(crm: string): Promise<boolean> {
  const alvo = chaveCrm(crm);
  if (!alvo) return false;
  const numero = alvo.split("/")[0];
  const candidatos = await db.perfilMedico.findMany({
    where: { crm: { contains: numero } },
    select: { crm: true },
    take: 50,
  });
  return candidatos.some((c) => chaveCrm(c.crm) === alvo);
}

type BaseConta = { supabaseId: string | null; nome: string; email: string; senhaHash: string };

export async function criarContaPaciente(
  tx: Prisma.TransactionClient,
  conta: BaseConta,
  dados: DadosCadastroPaciente,
  aceite: AceiteValidado,
): Promise<{ row: { id: string; nome: string; email: string; precisaTrocarSenha: boolean; supabaseId: string | null }; linhas: LinhasAceite }> {
  const row = await tx.user.create({
    data: {
      supabaseId: conta.supabaseId,
      nome: conta.nome,
      email: conta.email,
      senhaHash: conta.senhaHash,
      role: "PACIENTE",
      perfilPaciente: { create: dadosPerfilPaciente(dados) },
    },
  });
  const linhas = await gravarAceiteCadastro(tx, row.id, "PACIENTE", aceite);
  return { row, linhas };
}

/**
 * Médico do cadastro público: nasce com PerfilMedico.status "pendente" — não
 * aparece para pacientes nem atende (medicoPodeAtender) até a administração
 * aprovar em Médicos → Validação.
 */
export async function criarContaMedico(
  tx: Prisma.TransactionClient,
  conta: BaseConta,
  dados: DadosCadastroMedico,
  aceite: AceiteValidado,
): Promise<{ row: { id: string; nome: string; email: string; precisaTrocarSenha: boolean; supabaseId: string | null }; linhas: LinhasAceite }> {
  const row = await tx.user.create({
    data: {
      supabaseId: conta.supabaseId,
      nome: conta.nome,
      email: conta.email,
      senhaHash: conta.senhaHash,
      role: "MEDICO",
      perfilMedico: {
        create: {
          crm: dados.crm,
          especialidade: dados.especialidade,
          rqe: dados.rqe,
          cpf: dados.cpf,
          dataNascimento: dados.dataNascimento,
          genero: dados.genero,
          telefone: dados.telefone,
          status: "pendente",
        },
      },
    },
  });
  const linhas = await gravarAceiteCadastro(tx, row.id, "MEDICO", aceite);
  // Aviso para a administração (broadcast por papel, sem dado pessoal).
  await tx.notificacao.create({
    data: {
      paraRole: "ADMIN",
      tipo: "suporte",
      titulo: "Novo médico aguardando aprovação",
      texto: `${dados.especialidade} · ${dados.crm}. Confira em Médicos → Validação.`,
    },
  });
  return { row, linhas };
}

/** Remove a conta recém-criada no Supabase Auth (best effort, via service role). */
export async function desfazerAuth(supabaseId: string) {
  try {
    // Nunca apaga um Auth que já pertence a uma conta existente na BION.
    if (await db.user.findUnique({ where: { supabaseId }, select: { id: true } })) return;
    const { error } = await createSupabaseAdminClient().auth.admin.deleteUser(supabaseId);
    if (error) throw error;
  } catch {
    await registrarAudit(null, {
      acao: "CADASTRO_ROLLBACK_AUTH_FALHOU",
      categoria: "autenticacao",
      severidade: "critical",
      entidade: "supabase_auth",
      entidadeId: supabaseId,
      detalhes: "Transação do cadastro falhou e a conta no Supabase Auth não pôde ser removida",
    });
  }
}

