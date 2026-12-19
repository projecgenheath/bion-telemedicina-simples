import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { hashSenha, registrarAudit, supabaseAdminOuNull } from "@/lib/server/auth";
import { exigirUsuarioClinica } from "@/lib/server/clinica-acesso";
import { falha, lerCorpoJson, ok } from "@/lib/server/http";
import { gerarSenhaTemporaria } from "@/lib/server/senha-temporaria";
import { dateParaDiaIso, diaParaDate, hojeSaoPaulo } from "@/lib/server/bloqueio-agenda";
import { normalizarDiasAtendimento, normalizarPausasSemanais } from "@/lib/dias-atendimento";
import { normalizarGrade } from "@/lib/grade-semana";
import { validarCadastroMedicoClinica } from "@/lib/clinica-modulo";

const HORARIOS_PADRAO = [
  "08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30",
  "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30",
];

function formatarMedicoClinica(
  v: {
    id: string;
    ativo: boolean;
    valorCentavos: number | null;
    medico: {
      id: string;
      nome: string;
      email: string;
      status: string;
      perfilMedico: {
        crm: string;
        especialidade: string;
        valor: number;
        status: string;
        horariosDisponiveis: string;
        diasAtendimento: string;
        pausasSemanais: string;
      } | null;
      bloqueiosAgenda: { id: string; dia: Date; motivo: string }[];
    };
  },
) {
  const perfil = v.medico.perfilMedico;
  const grade = normalizarGrade(perfil?.horariosDisponiveis);
  const valorEfetivoCentavos = v.valorCentavos ?? Math.round((perfil?.valor ?? 150) * 100);
  return {
    vinculoId: v.id,
    medicoId: v.medico.id,
    nome: v.medico.nome,
    email: v.medico.email,
    crm: perfil?.crm ?? "",
    especialidade: perfil?.especialidade ?? "",
    ativo: v.ativo,
    statusMedico: perfil?.status ?? "ativo",
    valorCentavos: v.valorCentavos,
    valorEfetivoCentavos,
    grade,
    diasAtendimento: normalizarDiasAtendimento(perfil?.diasAtendimento),
    pausasSemanais: normalizarPausasSemanais(perfil?.pausasSemanais),
    bloqueiosFuturos: v.medico.bloqueiosAgenda.map((b) => ({
      id: b.id,
      dia: dateParaDiaIso(b.dia),
      motivo: b.motivo,
    })),
  };
}

/** GET /api/clinica/medicos — lista médicos vinculados à clínica com agenda e bloqueios futuros. */
export async function GET() {
  try {
    const { clinica } = await exigirUsuarioClinica();
    const hojeDate = diaParaDate(hojeSaoPaulo());

    const vinculos = await db.clinicaMedico.findMany({
      where: { clinicaId: clinica.id },
      orderBy: { criadoEm: "desc" },
      include: {
        medico: {
          select: {
            id: true,
            nome: true,
            email: true,
            status: true,
            perfilMedico: {
              select: {
                crm: true,
                especialidade: true,
                valor: true,
                status: true,
                horariosDisponiveis: true,
                diasAtendimento: true,
                pausasSemanais: true,
              },
            },
            bloqueiosAgenda: {
              where: { dia: { gte: hojeDate } },
              orderBy: { dia: "asc" },
              take: 120,
              select: { id: true, dia: true, motivo: true },
            },
          },
        },
      },
    });

    return ok({ medicos: vinculos.map(formatarMedicoClinica) });
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * POST /api/clinica/medicos — cadastra médico novo (já ativo direto pela clínica)
 * ou vincula médico já existente por e-mail em ClinicaMedico.
 */
export async function POST(req: NextRequest) {
  try {
    const { usuario, clinica } = await exigirUsuarioClinica();
    const bruto = await lerCorpoJson(req);
    const validado = validarCadastroMedicoClinica(bruto);
    if (!validado.ok) {
      return Response.json({ erro: validado.erro, campo: validado.campo }, { status: 400 });
    }
    const d = validado.dados;

    const existente = await db.user.findUnique({
      where: { email: d.email },
      include: { perfilMedico: true },
    });

    // Fluxo 1: vincular médico já existente (por e-mail)
    if (d.modo === "vincular") {
      if (!existente || existente.role !== "MEDICO" || !existente.perfilMedico) {
        return Response.json(
          { erro: "Nenhum médico encontrado com este e-mail.", campo: "email" },
          { status: 404 },
        );
      }
      const jaVinculado = await db.clinicaMedico.findUnique({
        where: { clinicaId_medicoId: { clinicaId: clinica.id, medicoId: existente.id } },
      });
      if (jaVinculado) {
        return Response.json(
          { erro: "Este médico já está vinculado à sua clínica.", campo: "email" },
          { status: 409 },
        );
      }
      const vinculo = await db.clinicaMedico.create({
        data: {
          clinicaId: clinica.id,
          medicoId: existente.id,
          ativo: true,
          valorCentavos: d.valorCentavos,
        },
        include: {
          medico: {
            select: {
              id: true,
              nome: true,
              email: true,
              status: true,
              perfilMedico: {
                select: {
                  crm: true,
                  especialidade: true,
                  valor: true,
                  status: true,
                  horariosDisponiveis: true,
                  diasAtendimento: true,
                  pausasSemanais: true,
                },
              },
              bloqueiosAgenda: {
                where: { dia: { gte: diaParaDate(hojeSaoPaulo()) } },
                orderBy: { dia: "asc" },
                select: { id: true, dia: true, motivo: true },
              },
            },
          },
        },
      });

      await registrarAudit(usuario, {
        acao: "CLINICA_MEDICO_VINCULADO",
        categoria: "usuario",
        entidade: "clinica_medico",
        entidadeId: vinculo.id,
        detalhes: `Clínica ${clinica.id} vinculou médico ${existente.id}`,
      });

      return ok({ medico: formatarMedicoClinica(vinculo), vinculado: true });
    }

    // Fluxo 2: cadastrar médico novo (clínica ativa direto — status "ativo")
    if (existente) {
      return Response.json(
        {
          erro:
            existente.role === "MEDICO"
              ? "Já existe um médico com este e-mail. Use a opção de vincular médico existente."
              : "Já existe uma conta cadastrada com este e-mail.",
          campo: "email",
        },
        { status: 409 },
      );
    }

    const senhaTemporaria = gerarSenhaTemporaria();
    const senhaHash = await hashSenha(senhaTemporaria);

    const supaAdmin = supabaseAdminOuNull();
    let supabaseId: string | null = null;
    if (supaAdmin) {
      const criadoAuth = await supaAdmin.auth.admin.createUser({
        email: d.email,
        password: senhaTemporaria,
        email_confirm: true,
        user_metadata: { nome: d.nome },
      });
      if (criadoAuth.data.user) supabaseId = criadoAuth.data.user.id;
    }

    let vinculoCriado;
    try {
      vinculoCriado = await db.$transaction(async (tx) => {
        const userMedico = await tx.user.create({
          data: {
            nome: d.nome,
            email: d.email,
            senhaHash,
            supabaseId,
            role: "MEDICO",
            status: "ativo",
            precisaTrocarSenha: true,
            perfilMedico: {
              create: {
                crm: d.crm,
                especialidade: d.especialidade,
                valor: d.valorCentavos / 100,
                status: "ativo",
                horariosDisponiveis: JSON.stringify(HORARIOS_PADRAO),
                diasAtendimento: JSON.stringify([1, 2, 3, 4, 5]),
                pausasSemanais: "[]",
                idiomas: JSON.stringify(["Português"]),
              },
            },
          },
        });
        return tx.clinicaMedico.create({
          data: {
            clinicaId: clinica.id,
            medicoId: userMedico.id,
            ativo: true,
            valorCentavos: d.valorCentavos,
          },
          include: {
            medico: {
              select: {
                id: true,
                nome: true,
                email: true,
                status: true,
                perfilMedico: {
                  select: {
                    crm: true,
                    especialidade: true,
                    valor: true,
                    status: true,
                    horariosDisponiveis: true,
                    diasAtendimento: true,
                    pausasSemanais: true,
                  },
                },
                bloqueiosAgenda: {
                  where: { dia: { gte: diaParaDate(hojeSaoPaulo()) } },
                  orderBy: { dia: "asc" },
                  select: { id: true, dia: true, motivo: true },
                },
              },
            },
          },
        });
      });
    } catch (erroTx) {
      if (supaAdmin && supabaseId) {
        await supaAdmin.auth.admin.deleteUser(supabaseId).catch(() => {});
      }
      throw erroTx;
    }

    await registrarAudit(usuario, {
      acao: "CLINICA_MEDICO_CRIADO",
      categoria: "usuario",
      entidade: "medico",
      entidadeId: vinculoCriado.medicoId,
      detalhes: `Clínica ${clinica.id} cadastrou médico ${vinculoCriado.medicoId} (ativo direto)`,
    });

    return ok({
      medico: formatarMedicoClinica(vinculoCriado),
      vinculado: false,
      credenciais: {
        email: d.email,
        senhaTemporaria,
      },
    });
  } catch (erro) {
    return falha(erro);
  }
}
