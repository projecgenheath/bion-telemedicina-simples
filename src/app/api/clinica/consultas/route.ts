import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import {
  exigirUsuarioClinica,
  mascararCpfPacienteClinica,
  protegerCpfPacienteClinica,
} from "@/lib/server/clinica-acesso";
import { exigirChaveCofre } from "@/lib/server/cofre";
import {
  conferirDiasEPausas,
  consultaEmHorarioVedado,
  dateParaDiaIso,
  diaBloqueado,
  diaParaDate,
  ERRO_DIA_BLOQUEADO,
  ERRO_HORARIO_VEDADO,
  hojeSaoPaulo,
  OPCOES_TX_TRAVA,
  travarDiaDoMedico,
} from "@/lib/server/bloqueio-agenda";
import { STATUS_LIBERAM_HORARIO } from "@/lib/server/financeiro";
import { dataIsoClinica, fmtHoraClinica, instanteNoFuso } from "@/lib/server/fuso";
import {
  dataCalendarioValida,
  serializarConsultaAdminClinica,
  validarAgendamentoClinica,
} from "@/lib/clinica-modulo";
import { falha, lerCorpoJson, ok } from "@/lib/server/http";
import {
  calcularExpiracaoAcesso,
  montarComprovanteConsulta,
  montarUrlAcessoConsulta,
  resumoAcessoConsulta,
} from "@/lib/acesso-consulta";
import {
  gerarQrCodeDataUrl,
  gerarTokenAcessoOpaco,
  hashTokenAcesso,
  origemPublicaAcesso,
  respostaComHeadersAcesso,
} from "@/lib/server/acesso-consulta";

/**
 * GET /api/clinica/consultas — lista consultas da clínica com filtros opcionais
 * (data, status, medicoId). Retorna APENAS dados administrativos (zero dado clínico).
 */
export async function GET(req: NextRequest) {
  try {
    const { clinica } = await exigirUsuarioClinica();
    const dataParam = (req.nextUrl.searchParams.get("data") ?? "").trim();
    const statusParam = (req.nextUrl.searchParams.get("status") ?? "").trim();
    const medicoIdParam = (req.nextUrl.searchParams.get("medicoId") ?? "").trim();

    let filtroData: { gte: Date; lt: Date } | undefined;
    if (dataParam) {
      if (!dataCalendarioValida(dataParam)) {
        return Response.json({ erro: "Filtro data inválido (use AAAA-MM-DD)." }, { status: 400 });
      }
      const [ano, mes, dia] = dataParam.split("-").map(Number);
      filtroData = {
        gte: instanteNoFuso(ano, mes, dia, 0, 0),
        lt: instanteNoFuso(ano, mes, dia + 1, 0, 0),
      };
    }

    const linhas = await db.consulta.findMany({
      where: {
        clinicaId: clinica.id,
        ...(filtroData ? { dataInicio: filtroData } : {}),
        ...(statusParam ? { status: statusParam } : {}),
        ...(medicoIdParam ? { medicoId: medicoIdParam } : {}),
      },
      orderBy: { dataInicio: "desc" },
      take: 200,
      // Select estritamente administrativo — NUNCA lê motivoConsulta, resumoMedico,
      // evolucao, anamnese ou documentos.
      select: {
        id: true,
        dataInicio: true,
        status: true,
        cobranca: true,
        pago: true,
        pagamentoConfirmadoEm: true,
        valor: true,
        especialidade: true,
        medico: {
          select: {
            id: true,
            nome: true,
            perfilMedico: { select: { crm: true, especialidade: true } },
          },
        },
        pacienteClinica: {
          select: {
            id: true,
            nome: true,
            cpfCifrado: true,
            dataNascimento: true,
          },
        },
        paciente: {
          select: { nome: true },
        },
        acessoConsulta: {
          select: {
            expiraEm: true,
            revogadoEm: true,
            bloqueadoAte: true,
            tentativasFalhas: true,
            ultimoAcessoEm: true,
          },
        },
      },
    });

    const consultas = linhas.map((c) =>
      serializarConsultaAdminClinica({
        id: c.id,
        data: dataIsoClinica(c.dataInicio),
        horario: fmtHoraClinica(c.dataInicio),
        dataInicio: c.dataInicio,
        status: c.status,
        cobranca: c.cobranca,
        pago: c.pago,
        pagamentoConfirmadoEm: c.pagamentoConfirmadoEm,
        valorReais: c.valor,
        medico: {
          id: c.medico.id,
          nome: c.medico.nome,
          crm: c.medico.perfilMedico?.crm ?? "",
          especialidade: c.medico.perfilMedico?.especialidade ?? c.especialidade,
        },
        paciente: {
          id: c.pacienteClinica?.id ?? null,
          nome: c.pacienteClinica?.nome ?? c.paciente.nome,
          cpfMascarado: c.pacienteClinica
            ? mascararCpfPacienteClinica(clinica.id, c.pacienteClinica.cpfCifrado)
            : "•••.•••.•••-••",
          dataNascimento: c.pacienteClinica ? dateParaDiaIso(c.pacienteClinica.dataNascimento) : null,
        },
        acesso: resumoAcessoConsulta(c.acessoConsulta),
      }),
    );

    return ok({ consultas });
  } catch (erro) {
    return falha(erro);
  }
}

/**
 * POST /api/clinica/consultas — agenda teleconsulta eletiva pela clínica.
 * Nasce com status "em_espera" e pago: false; na cobrança externa a recepção
 * confirma o pagamento antes de liberar a sala.
 */
export async function POST(req: NextRequest) {
  try {
    const { usuario, clinica } = await exigirUsuarioClinica();
    const bruto = await lerCorpoJson(req);
    const hojeIso = hojeSaoPaulo();
    const validado = validarAgendamentoClinica(bruto, hojeIso);
    if (!validado.ok) {
      return Response.json({ erro: validado.erro, campo: validado.campo }, { status: 400 });
    }
    const d = validado.dados;

    const vinculoMedico = await db.clinicaMedico.findUnique({
      where: { clinicaId_medicoId: { clinicaId: clinica.id, medicoId: d.medicoId } },
      include: {
        medico: {
          select: {
            id: true,
            nome: true,
            status: true,
            perfilMedico: {
              select: {
                crm: true,
                especialidade: true,
                valor: true,
                status: true,
                diasAtendimento: true,
                pausasSemanais: true,
              },
            },
          },
        },
      },
    });

    if (!vinculoMedico || !vinculoMedico.ativo || !vinculoMedico.medico.perfilMedico || vinculoMedico.medico.status !== "ativo") {
      return Response.json(
        { erro: "Médico não encontrado ou inativo nesta clínica.", campo: "medicoId" },
        { status: 404 },
      );
    }

    const [ano, mes, dia] = d.data.split("-").map(Number);
    const [hora, minuto] = d.horario.split(":").map(Number);
    const dataInicio = instanteNoFuso(ano, mes, dia, hora, minuto);

    if (dataInicio.getTime() <= Date.now()) {
      return Response.json({ erro: "Escolha uma data e horário futuros.", campo: "horario" }, { status: 400 });
    }
    if (consultaEmHorarioVedado(dataInicio)) {
      return Response.json({ erro: ERRO_HORARIO_VEDADO, campo: "horario" }, { status: 409 });
    }

    const perfil = vinculoMedico.medico.perfilMedico;
    const erroGrade = conferirDiasEPausas(perfil, dataInicio);
    if (erroGrade) {
      return Response.json({ erro: erroGrade, campo: "horario" }, { status: 409 });
    }

    // Garante chave do cofre antes de abrir transação
    exigirChaveCofre();
    const { cpfCifrado, cpfHash } = protegerCpfPacienteClinica(clinica.id, {
      nome: d.pacienteNome,
      cpfDigitos: d.pacienteCpfDigitos,
      dataNascimento: d.pacienteDataNascimento,
    });
    const dnDate = diaParaDate(d.pacienteDataNascimento);
    const valorReais =
      vinculoMedico.valorCentavos !== null
        ? vinculoMedico.valorCentavos / 100
        : perfil.valor;

    const resultado = await db.$transaction(async (tx) => {
      await travarDiaDoMedico(tx, d.medicoId, dataInicio);

      if (await diaBloqueado(tx, d.medicoId, dataInicio)) {
        return { conflito: ERRO_DIA_BLOQUEADO } as const;
      }

      // Agenda compartilhada: impede conflito em qualquer clínica ou B2C
      const conflito = await tx.consulta.findFirst({
        where: {
          medicoId: d.medicoId,
          dataInicio,
          status: { notIn: STATUS_LIBERAM_HORARIO },
        },
        select: { id: true },
      });
      if (conflito) {
        return { conflito: "Este horário já está ocupado na agenda do médico." } as const;
      }

      // Busca ou cria PacienteClinica + User técnico sem login
      let pacienteClinica = await tx.pacienteClinica.findUnique({
        where: { clinicaId_cpfHash: { clinicaId: clinica.id, cpfHash } },
      });

      let techUserId = pacienteClinica?.userId ?? null;
      if (!techUserId) {
        const techUser = await tx.user.create({
          data: {
            nome: d.pacienteNome,
            email: `pac.${crypto.randomUUID()}@sem-login.bion.internal`,
            senhaHash: "sem-login:",
            role: "PACIENTE",
            status: "ativo",
            precisaTrocarSenha: false,
          },
          select: { id: true },
        });
        techUserId = techUser.id;
      }

      if (!pacienteClinica) {
        pacienteClinica = await tx.pacienteClinica.create({
          data: {
            clinicaId: clinica.id,
            nome: d.pacienteNome,
            cpfCifrado,
            cpfHash,
            dataNascimento: dnDate,
            userId: techUserId,
          },
        });
      } else {
        pacienteClinica = await tx.pacienteClinica.update({
          where: { id: pacienteClinica.id },
          data: {
            nome: d.pacienteNome,
            cpfCifrado,
            dataNascimento: dnDate,
            userId: techUserId,
          },
        });
      }

      const consulta = await tx.consulta.create({
        data: {
          clinicaId: clinica.id,
          pacienteClinicaId: pacienteClinica.id,
          pacienteId: techUserId,
          medicoId: d.medicoId,
          especialidade: perfil.especialidade,
          dataInicio,
          valor: valorReais,
          origem: "clinica",
          cobranca: clinica.modoCobranca,
          agendadoPorUserId: usuario.id,
          status: "em_espera",
          pago: false,
        },
      });

      const tokenAcesso = gerarTokenAcessoOpaco();
      const tokenHash = hashTokenAcesso(tokenAcesso);
      const expiraEm = calcularExpiracaoAcesso(dataInicio);
      const acessoConsulta = await tx.acessoConsulta.create({
        data: {
          consultaId: consulta.id,
          tokenHash,
          expiraEm,
        },
      });

      return { consulta, pacienteClinica, acessoConsulta, tokenAcesso } as const;
    }, OPCOES_TX_TRAVA);

    if ("conflito" in resultado) {
      return Response.json({ erro: resultado.conflito }, { status: 409 });
    }

    await registrarAudit(usuario, {
      acao: "CLINICA_CONSULTA_AGENDADA",
      categoria: "consulta",
      entidade: "consulta",
      entidadeId: resultado.consulta.id,
      detalhes: `Clínica ${clinica.id} agendou consulta ${resultado.consulta.id} com médico ${d.medicoId} (${clinica.modoCobranca})`,
    });

    const dto = serializarConsultaAdminClinica({
      id: resultado.consulta.id,
      data: dataIsoClinica(resultado.consulta.dataInicio),
      horario: fmtHoraClinica(resultado.consulta.dataInicio),
      dataInicio: resultado.consulta.dataInicio,
      status: resultado.consulta.status,
      cobranca: resultado.consulta.cobranca,
      pago: resultado.consulta.pago,
      pagamentoConfirmadoEm: resultado.consulta.pagamentoConfirmadoEm,
      valorReais: resultado.consulta.valor,
      medico: {
        id: vinculoMedico.medico.id,
        nome: vinculoMedico.medico.nome,
        crm: perfil.crm,
        especialidade: perfil.especialidade,
      },
      paciente: {
        id: resultado.pacienteClinica.id,
        nome: resultado.pacienteClinica.nome,
        cpfMascarado: mascararCpfPacienteClinica(clinica.id, resultado.pacienteClinica.cpfCifrado),
        dataNascimento: dateParaDiaIso(resultado.pacienteClinica.dataNascimento),
      },
      acesso: resumoAcessoConsulta(resultado.acessoConsulta),
    });

    const linkAcesso = montarUrlAcessoConsulta(resultado.tokenAcesso, origemPublicaAcesso());
    const qrCodeDataUrl = await gerarQrCodeDataUrl(linkAcesso);
    const comprovante = montarComprovanteConsulta({
      consultaId: resultado.consulta.id,
      clinicaNome: clinica.nome,
      medicoNome: vinculoMedico.medico.nome,
      medicoCrm: perfil.crm,
      data: dto.data,
      horario: dto.horario,
      pacienteNome: resultado.pacienteClinica.nome,
      linkAcesso,
      qrCodeDataUrl,
      expiraEm: resultado.acessoConsulta.expiraEm,
    });

    return respostaComHeadersAcesso({ consulta: dto, comprovante });
  } catch (erro) {
    return falha(erro);
  }
}
