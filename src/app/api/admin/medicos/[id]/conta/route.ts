import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { aplicarSideEffects } from "@/lib/server/dados";
import { ok, falha } from "@/lib/server/http";
import { estaAnonimizado } from "@/lib/server/lgpd";
import { limitarAsync, resposta429 } from "@/lib/server/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const LIMITE_POR_HORA = 60;

/**
 * GET /api/admin/medicos/[id]/conta — SOMENTE ADMIN.
 * Contato e acesso da conta do médico para a ficha: e-mail, se o e-mail já
 * foi confirmado no login (Supabase Auth), telefone e senha padrão pendente
 * de troca. A senha em si NUNCA sai do servidor (só o hash existe).
 * Cada consulta fica na auditoria (quem viu, qual médico); sem registro de
 * auditoria a resposta é 503 e nada é exibido, como no revelar do paciente.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const admin = await exigirPapel("ADMIN");
    const teto = await limitarAsync(`conta-medico:admin:${admin.id}`, LIMITE_POR_HORA, 3_600_000);
    if (!teto.permitido) return resposta429(teto.restanteSeg);

    const { id } = await ctx.params;
    const medico = await db.user.findFirst({ where: { id, role: "MEDICO" }, include: { perfilMedico: true } });
    if (!medico) return Response.json({ erro: "Médico não encontrado." }, { status: 404 });
    if (estaAnonimizado(medico)) {
      return Response.json({ erro: "Conta anonimizada (LGPD): não há contato para exibir." }, { status: 409 });
    }

    // Confirmação de e-mail vive no Supabase Auth, não no Prisma.
    let emailConfirmado: boolean | null = null;
    let confirmadoEm: string | null = null;
    if (medico.supabaseId) {
      const { data, error } = await createSupabaseAdminClient().auth.admin.getUserById(medico.supabaseId);
      if (!error && data.user) {
        emailConfirmado = Boolean(data.user.email_confirmed_at);
        confirmadoEm = data.user.email_confirmed_at ?? null;
      }
    }

    // Auditoria ANTES de devolver o contato: sem registro, sem exibição.
    const efeitos = await aplicarSideEffects(admin, undefined, {
      acao: "MEDICO_CONTA_CONSULTADA",
      categoria: "admin",
      severidade: "warning",
      entidade: "medico",
      entidadeId: id,
      detalhes: `Admin consultou contato e acesso do médico id ${id}.`,
    });
    if (!efeitos.audit) {
      const negada = Response.json(
        { erro: "Não foi possível registrar a auditoria; por isso o contato não foi exibido. Tente de novo.", codigo: "auditoria_indisponivel" },
        { status: 503 },
      );
      negada.headers.set("Cache-Control", "no-store");
      return negada;
    }

    const resp = ok({
      email: medico.email,
      emailConfirmado,
      confirmadoEm,
      precisaTrocarSenha: medico.precisaTrocarSenha,
      telefone: medico.perfilMedico?.telefone ?? "",
      // Documento do cadastro (dez/2026): a ficha apontava para a aba
      // Financeiro, que só mostra CNPJ de repasse — sem repasse, o admin
      // não via documento nenhum. CPF/CNPJ informados no cadastro ficam
      // aqui (admin-only, com auditoria, como o resto do contato).
      cpf: medico.perfilMedico?.cpf ?? "",
      cnpj: medico.perfilMedico?.cnpj ?? "",
    });
    resp.headers.set("Cache-Control", "no-store");
    return resp;
  } catch (e) {
    return falha(e);
  }
}
