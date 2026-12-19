import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { falha, ok } from "@/lib/server/http";

/**
 * GET /api/clinica/me — retorna os dados básicos da clínica vinculada ao
 * usuário autenticado com papel CLINICA.
 */
export async function GET() {
  try {
    const usuario = await exigirPapel("CLINICA");
    const vinculo = await db.usuarioClinica.findFirst({
      where: { userId: usuario.id, ativo: true },
      orderBy: { criadoEm: "asc" },
      include: {
        clinica: {
          include: {
            _count: {
              select: {
                usuarios: true,
                medicos: true,
                consultas: true,
              },
            },
          },
        },
      },
    });

    if (!vinculo) {
      return Response.json(
        { erro: "Nenhuma clínica ativa vinculada a esta conta." },
        { status: 404 },
      );
    }

    const c = vinculo.clinica;
    return ok({
      usuario: {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        papel: vinculo.papel,
      },
      clinica: {
        id: c.id,
        nome: c.nome,
        cnpj: c.cnpj,
        emailContato: c.emailContato,
        telefoneContato: c.telefoneContato,
        status: c.status,
        modoCobranca: c.modoCobranca,
        stripeOnboardingCompleto: c.stripeOnboardingCompleto,
        criadoEm: c.criadoEm.toISOString(),
        contagem: {
          usuarios: c._count.usuarios,
          medicos: c._count.medicos,
          consultas: c._count.consultas,
        },
      },
    });
  } catch (erro) {
    return falha(erro);
  }
}
