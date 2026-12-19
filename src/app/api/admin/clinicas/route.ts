import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import {
  exigirPapel,
  hashSenha,
  registrarAudit,
  supabaseAdminOuNull,
} from "@/lib/server/auth";
import { falha, lerCorpoJson, ok } from "@/lib/server/http";
import { gerarSenhaTemporaria } from "@/lib/server/senha-temporaria";
import { validarCadastroClinica } from "@/lib/clinicas-validacao";

/**
 * GET /api/admin/clinicas — lista clínicas parceiras com contagens de
 * usuários, médicos e consultas (exclusivo ADMIN).
 */
export async function GET() {
  try {
    await exigirPapel("ADMIN");
    const linhas = await db.clinica.findMany({
      orderBy: { criadoEm: "desc" },
      include: {
        _count: {
          select: {
            usuarios: true,
            medicos: true,
            consultas: true,
          },
        },
        usuarios: {
          where: { ativo: true },
          orderBy: { criadoEm: "asc" },
          take: 3,
          include: {
            user: { select: { id: true, nome: true, email: true, status: true } },
          },
        },
      },
    });

    const clinicas = linhas.map((c) => ({
      id: c.id,
      nome: c.nome,
      cnpj: c.cnpj,
      emailContato: c.emailContato,
      telefoneContato: c.telefoneContato,
      status: c.status,
      modoCobranca: c.modoCobranca,
      stripeAccountId: c.stripeAccountId,
      stripeOnboardingCompleto: c.stripeOnboardingCompleto,
      criadoEm: c.criadoEm.toISOString(),
      contagem: {
        usuarios: c._count.usuarios,
        medicos: c._count.medicos,
        consultas: c._count.consultas,
      },
      gestores: c.usuarios.map((u) => ({
        id: u.user.id,
        nome: u.user.nome,
        email: u.user.email,
        papel: u.papel,
        status: u.user.status,
      })),
    }));

    return ok({ clinicas });
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * POST /api/admin/clinicas — cadastra uma clínica parceira e cria seu
 * primeiro usuário gestor (role: "CLINICA", precisaTrocarSenha: true),
 * devolvendo a senha temporária uma única vez na resposta.
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await exigirPapel("ADMIN");
    const bruto = await lerCorpoJson(req);
    const validado = validarCadastroClinica(bruto);
    if (!validado.ok) {
      return Response.json({ erro: validado.erro, campo: validado.campo }, { status: 400 });
    }
    const d = validado.dados;

    const [cnpjExiste, emailExiste] = await Promise.all([
      db.clinica.findUnique({ where: { cnpj: d.cnpj }, select: { id: true } }),
      db.user.findUnique({ where: { email: d.gestorEmail }, select: { id: true } }),
    ]);

    if (cnpjExiste) {
      return Response.json(
        { erro: "Já existe uma clínica cadastrada com este CNPJ.", campo: "cnpj" },
        { status: 409 },
      );
    }
    if (emailExiste) {
      return Response.json(
        { erro: "Já existe uma conta cadastrada com este e-mail.", campo: "gestorEmail" },
        { status: 409 },
      );
    }

    const senhaTemporaria = gerarSenhaTemporaria();
    const senhaHash = await hashSenha(senhaTemporaria);

    // Se o Supabase Auth admin estiver configurado, já provisiona o usuário no Auth
    // (com rollback em caso de falha na transação Prisma). Caso contrário, o login
    // legado com bcrypt cria/sincroniza no primeiro acesso (mesmo padrão de /api/medicos).
    const supaAdmin = supabaseAdminOuNull();
    let supabaseId: string | null = null;
    if (supaAdmin) {
      const criadoAuth = await supaAdmin.auth.admin.createUser({
        email: d.gestorEmail,
        password: senhaTemporaria,
        email_confirm: true,
        user_metadata: { nome: d.gestorNome },
      });
      if (criadoAuth.data.user) {
        supabaseId = criadoAuth.data.user.id;
      }
    }

    let resultado: {
      clinica: {
        id: string;
        nome: string;
        cnpj: string;
        emailContato: string | null;
        telefoneContato: string | null;
        status: string;
        modoCobranca: string;
        stripeAccountId: string | null;
        stripeOnboardingCompleto: boolean;
        criadoEm: Date;
      };
      gestor: { id: string; nome: string; email: string; status: string };
    };

    try {
      resultado = await db.$transaction(async (tx) => {
        const clinica = await tx.clinica.create({
          data: {
            nome: d.nome,
            cnpj: d.cnpj,
            emailContato: d.emailContato,
            telefoneContato: d.telefoneContato,
            status: "ativa",
            modoCobranca: d.modoCobranca,
          },
        });
        const gestor = await tx.user.create({
          data: {
            nome: d.gestorNome,
            email: d.gestorEmail,
            senhaHash,
            supabaseId,
            role: "CLINICA",
            status: "ativo",
            precisaTrocarSenha: true,
          },
          select: { id: true, nome: true, email: true, status: true },
        });
        await tx.usuarioClinica.create({
          data: {
            userId: gestor.id,
            clinicaId: clinica.id,
            papel: "gestor",
            ativo: true,
          },
        });
        return { clinica, gestor };
      });
    } catch (erroTx) {
      if (supaAdmin && supabaseId) {
        await supaAdmin.auth.admin.deleteUser(supabaseId).catch(() => {});
      }
      throw erroTx;
    }

    await registrarAudit(admin, {
      acao: "CLINICA_CRIADA",
      categoria: "admin",
      entidade: "clinica",
      entidadeId: resultado.clinica.id,
      detalhes: `Clínica ${resultado.clinica.id} cadastrada pela administração (gestor ${resultado.gestor.id})`,
    });

    return ok({
      clinica: {
        id: resultado.clinica.id,
        nome: resultado.clinica.nome,
        cnpj: resultado.clinica.cnpj,
        emailContato: resultado.clinica.emailContato,
        telefoneContato: resultado.clinica.telefoneContato,
        status: resultado.clinica.status,
        modoCobranca: resultado.clinica.modoCobranca,
        stripeAccountId: resultado.clinica.stripeAccountId,
        stripeOnboardingCompleto: resultado.clinica.stripeOnboardingCompleto,
        criadoEm: resultado.clinica.criadoEm.toISOString(),
        contagem: { usuarios: 1, medicos: 0, consultas: 0 },
        gestores: [
          {
            id: resultado.gestor.id,
            nome: resultado.gestor.nome,
            email: resultado.gestor.email,
            papel: "gestor",
            status: resultado.gestor.status,
          },
        ],
      },
      // Credenciais exibidas uma única vez para o admin repassar ao gestor da clínica.
      credenciais: {
        email: resultado.gestor.email,
        senhaTemporaria,
      },
    });
  } catch (erro) {
    return falha(erro);
  }
}
