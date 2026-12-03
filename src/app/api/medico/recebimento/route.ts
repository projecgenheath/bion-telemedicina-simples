import { exigirPapel } from "@/lib/server/auth";
import { ok, falha } from "@/lib/server/http";

/**
 * PIX saiu da área do médico (só Stripe). Estas rotas ficam apenas para
 * responder a apps/abas antigos, sem mexer em nada no banco:
 *  - GET devolve `recebimento: null` (nunca a chave, nem mascarada) e
 *    `desativado: true`;
 *  - PUT recusa com 410 e NÃO grava. A tabela DadosRecebimentoMedico e as
 *    colunas continuam intactas (o admin ainda lê o legado); não há migração.
 * Só MEDICO (admin/paciente → 403, como antes).
 */
export async function GET() {
  try {
    await exigirPapel("MEDICO");
    return ok({ recebimento: null, perfilTemCnpj: false, desativado: true });
  } catch (erro) {
    return falha(erro);
  }
}

export async function PUT() {
  try {
    await exigirPapel("MEDICO");
    return Response.json(
      { erro: "O cadastro de chave PIX foi desativado. Os recebimentos são feitos pela sua conta Stripe.", codigo: "pix_desativado" },
      { status: 410 },
    );
  } catch (erro) {
    return falha(erro);
  }
}
