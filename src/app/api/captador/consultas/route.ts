import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { registrarAudit } from "@/lib/server/auth";
import { exigirCaptadorAprovado } from "@/lib/server/captador-acesso";
import { protegerCpfPacienteSemConta } from "@/lib/server/captador-paciente";
import { exigirChaveCofre } from "@/lib/server/cofre";
import {
  conferirDiasEPausas,
  consultaEmHorarioVedado,
  diaParaDate,
  ERRO_HORARIO_VEDADO,
  hojeSaoPaulo,
  OPCOES_TX_TRAVA,
  travarDiaDoMedico,
} from "@/lib/server/bloqueio-agenda";
import {
  conferirHorarioNaTransacao,
  horarioNaGrade,
  STATUS_LIBERAM_HORARIO,
  janelaSobreposicao,
} from "@/lib/server/financeiro";
import { instanteNoFuso } from "@/lib/server/fuso";
import { falha, lerCorpoJson } from "@/lib/server/http";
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
import { SELECT_CONSULTA_CAPTADOR } from "@/lib/server/captador-consultas-select";
import {
  dataCalendarioValidaCaptador,
  decidirVinculoCarteira,
  ERRO_PACIENTE_VINCULADO_OUTRO_CAPTADOR,
  serializarConsultaCaptador,
  validarAgendamentoCaptador,
  type LinhaConsultaCaptador,
} from "@/lib/captador-agendamento";

function falhaSemCache(erro: unknown) {
  const res = falha(erro);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

/**
 * GET /api/captador/consultas — lista SOMENTE as consultas criadas pelo captador
 * logado (captadorId === perfil.id e agendadas por ele; as que o paciente marcou
 * direto entram só em /api/captador/comissoes, sem identificação), com filtros opcionais (busca por nome do
 * paciente, data, status, medicoId). Whitelist LGPD estrita.
 * Inclui o resumo rápido do painel (agendamentos, carteira, previsão de comissão).
 */
export async function GET(req: NextRequest) {
  try {
    const { usuario, perfil } = await exigirCaptadorAprovado();
    // Pela carteira (PR 7), a consulta que o paciente marcou direto também recebe
    // captadorId; quem agendou é o que separa as duas.
    const agendadasPorMim = { captadorId: perfil.id, agendadoPorUserId: usuario.id };
    const sp = req.nextUrl.searchParams;
    const busca = (sp.get("busca") ?? "").trim().slice(0, 80);
    const dataParam = (sp.get("data") ?? "").trim();
    const statusParam = (sp.get("status") ?? "").trim().slice(0, 40);
    const medicoIdParam = (sp.get("medicoId") ?? "").trim().slice(0, 80);

    let filtroData: { gte: Date; lt: Date } | undefined;
    if (dataParam) {
      if (!dataCalendarioValidaCaptador(dataParam)) {
        return respostaComHeadersAcesso({ erro: "Filtro data inválido (use AAAA-MM-DD)." }, 400);
      }
      const [ano, mes, dia] = dataParam.split("-").map(Number);
      filtroData = { gte: instanteNoFuso(ano, mes, dia, 0, 0), lt: instanteNoFuso(ano, mes, dia + 1, 0, 0) };
    }

    const agora = new Date();
    const [linhas, totalAgendamentos, vinculosAtivos, vinculosReservados, comissoes] = await Promise.all([
      db.consulta.findMany({
        where: {
          ...agendadasPorMim,
          ...(filtroData ? { dataInicio: filtroData } : {}),
          ...(statusParam ? { status: statusParam } : {}),
          ...(medicoIdParam ? { medicoId: medicoIdParam } : {}),
          ...(busca ? { pacienteSemConta: { nomeCompleto: { contains: busca, mode: "insensitive" as const } } } : {}),
        },
        orderBy: { dataInicio: "desc" },
        take: 200,
        select: SELECT_CONSULTA_CAPTADOR,
      }),
      db.consulta.count({ where: agendadasPorMim }),
      db.vinculoCaptadorPaciente.count({
        where: { captadorId: perfil.id, status: "ativo", expiraEm: { gt: agora } },
      }),
      db.vinculoCaptadorPaciente.count({ where: { captadorId: perfil.id, status: "reservado" } }),
      db.comissaoCaptador.groupBy({
        by: ["status"],
        where: { captadorId: perfil.id },
        _sum: { valorCentavos: true },
      }),
    ]);

    const consultas = (linhas as unknown as LinhaConsultaCaptador[]).map((l) => serializarConsultaCaptador(l, agora));

    // Previsão: estimativa de 7,5% das consultas ainda não pagas e não canceladas.
    // Os valores reais (confirmada, paga, estornada) vêm de ComissaoCaptador.
    const somaStatus = (s: string) => comissoes.find((c) => c.status === s)?._sum.valorCentavos ?? 0;
    const semComissao = await db.consulta.findMany({
      where: { ...agendadasPorMim, pago: false, status: { not: "cancelada" }, comissoesCaptador: { none: {} } },
      select: { valor: true },
      take: 1000,
    });
    const estimativaNaoPagas = semComissao.reduce(
      (acc, c) => acc + Math.round(Math.round((c.valor ?? 0) * 100) * 0.075),
      0,
    );

    return respostaComHeadersAcesso({
      consultas,
      resumo: {
        agendamentos: totalAgendamentos,
        carteiraAtivos: vinculosAtivos,
        carteiraReservados: vinculosReservados,
        comissaoPrevistaCentavos: somaStatus("prevista") + estimativaNaoPagas,
        comissaoConfirmadaCentavos: somaStatus("confirmada"),
        comissaoPagaCentavos: somaStatus("paga"),
        comissaoEstornadaCentavos: somaStatus("estornada"),
      },
    });
  } catch (erro) {
    return falhaSemCache(erro);
  }
}

class ErroCarteira extends Error {
  status = 409;
}

/**
 * POST /api/captador/consultas — o captador aprovado agenda um paciente sem conta
 * com um médico ativo da plataforma. Protege a carteira de 12 meses, cria a
 * consulta aguardando pagamento (pago: false; pagamento pelo paciente via
 * Stripe no link/QR Code — PR 5) e gera o AcessoConsulta, devolvendo o
 * link/QR Code UMA única vez (só o hash do token fica no banco).
 */
export async function POST(req: NextRequest) {
  try {
    const { usuario, perfil } = await exigirCaptadorAprovado();
    const bruto = await lerCorpoJson(req);
    const validado = validarAgendamentoCaptador(bruto, hojeSaoPaulo());
    if (!validado.ok) {
      return respostaComHeadersAcesso({ erro: validado.erro, campo: validado.campo }, 400);
    }
    const d = validado.dados;

    const medico = await db.user.findFirst({
      where: { id: d.medicoId, role: "MEDICO", status: "ativo", perfilMedico: { status: "ativo" } },
      select: {
        id: true,
        nome: true,
        perfilMedico: {
          select: {
            crm: true,
            especialidade: true,
            valor: true,
            diasAtendimento: true,
            pausasSemanais: true,
            horariosDisponiveis: true,
          },
        },
      },
    });
    if (!medico || !medico.perfilMedico) {
      return respostaComHeadersAcesso({ erro: "Médico não encontrado ou indisponível.", campo: "medicoId" }, 404);
    }
    const perfilMedico = medico.perfilMedico;

    const [ano, mes, dia] = d.data.split("-").map(Number);
    const [hora, minuto] = d.horario.split(":").map(Number);
    const dataInicio = instanteNoFuso(ano, mes, dia, hora, minuto);

    if (dataInicio.getTime() <= Date.now()) {
      return respostaComHeadersAcesso({ erro: "Escolha uma data e horário futuros.", campo: "horario" }, 400);
    }
    if (consultaEmHorarioVedado(dataInicio)) {
      return respostaComHeadersAcesso({ erro: ERRO_HORARIO_VEDADO, campo: "horario" }, 409);
    }
    const erroGrade = conferirDiasEPausas(perfilMedico, dataInicio);
    if (erroGrade) return respostaComHeadersAcesso({ erro: erroGrade, campo: "horario" }, 409);
    if (!horarioNaGrade(perfilMedico, dataInicio)) {
      return respostaComHeadersAcesso({ erro: "Esse horário não faz parte da agenda do médico.", campo: "horario" }, 409);
    }

    exigirChaveCofre();
    const { cpfCifrado, cpfHash, cpfUltimos4 } = protegerCpfPacienteSemConta({
      nomeCompleto: d.nomeCompleto,
      cpfDigitos: d.cpfDigitos,
      dataNascimento: d.dataNascimento,
    });
    const dnDate = diaParaDate(d.dataNascimento);
    const agora = new Date();

    const resultado = await db.$transaction(async (tx) => {
      // Mesma trava (médico, dia) do agendamento padrão e do bloqueio de agenda.
      await travarDiaDoMedico(tx, d.medicoId, dataInicio);

      // Serializa agendamentos simultâneos do MESMO CPF (carteira de 12 meses).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`captador-cpf:${cpfHash}`}::text))`;

      // Médico ativo + dia bloqueado + grade + conflito por sobreposição de 30 min
      // (consultas e reservas de remarcação) — mesma checagem do app do paciente.
      const erroHorario = await conferirHorarioNaTransacao(tx, {
        consultaId: "novo",
        medicoId: d.medicoId,
        dataInicio,
      });
      if (erroHorario) return { conflito: erroHorario } as const;

      // ---- Carteira de 12 meses ----
      const vinculos = await tx.vinculoCaptadorPaciente.findMany({
        where: { cpfHash, status: { in: ["ativo", "reservado"] } },
        select: { id: true, captadorId: true, status: true, expiraEm: true, reservadoEm: true },
      });
      const decisao = decidirVinculoCarteira(vinculos, perfil.id, agora);
      if (decisao.tipo === "bloqueado_outro_captador") {
        throw new ErroCarteira(ERRO_PACIENTE_VINCULADO_OUTRO_CAPTADOR);
      }

      // ---- Paciente sem conta (um por CPF) ----
      const existente = await tx.pacienteSemConta.findUnique({
        where: { cpfHash },
        select: { id: true },
      });
      let pacienteSemContaId: string;
      let techUserId: string | null = null;
      if (existente) {
        pacienteSemContaId = existente.id;
        const anterior = await tx.consulta.findFirst({
          where: { pacienteSemContaId: existente.id },
          orderBy: { createdAt: "desc" },
          select: { pacienteId: true },
        });
        techUserId = anterior?.pacienteId ?? null;
        await tx.pacienteSemConta.update({
          where: { id: existente.id },
          data: {
            nomeCompleto: d.nomeCompleto,
            cpfCifrado,
            cpfUltimos4,
            dataNascimento: dnDate,
            ...(d.telefone ? { telefone: d.telefone } : {}),
          },
        });
      } else {
        const criado = await tx.pacienteSemConta.create({
          data: {
            cpfHash,
            cpfCifrado,
            cpfUltimos4,
            nomeCompleto: d.nomeCompleto,
            dataNascimento: dnDate,
            telefone: d.telefone,
          },
          select: { id: true },
        });
        pacienteSemContaId = criado.id;
      }

      // Consulta.pacienteId é obrigatório: usuário técnico sem login (mesmo
      // padrão do agendamento pela clínica).
      if (!techUserId) {
        const techUser = await tx.user.create({
          data: {
            nome: d.nomeCompleto,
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

      // Mesmo paciente sem conta não pode ter duas consultas sobrepostas.
      const janela = janelaSobreposicao(dataInicio);
      const choquePaciente = await tx.consulta.findFirst({
        where: {
          pacienteSemContaId,
          dataInicio: { gt: janela.gt, lt: janela.lt },
          status: { notIn: STATUS_LIBERAM_HORARIO },
        },
        select: { id: true },
      });
      if (choquePaciente) {
        return { conflito: "Este paciente já tem uma consulta marcada nesse horário." } as const;
      }

      let vinculoCaptadorId: string;
      if (decisao.tipo === "criar_reserva") {
        const novo = await tx.vinculoCaptadorPaciente.create({
          data: {
            captadorId: perfil.id,
            pacienteSemContaId,
            cpfHash,
            status: "reservado",
            reservadoEm: agora,
          },
          select: { id: true },
        });
        vinculoCaptadorId = novo.id;
      } else {
        vinculoCaptadorId = decisao.vinculoId;
        await tx.vinculoCaptadorPaciente.updateMany({
          where: { id: vinculoCaptadorId, pacienteSemContaId: null },
          data: { pacienteSemContaId },
        });
      }

      const consulta = await tx.consulta.create({
        data: {
          captadorId: perfil.id,
          pacienteSemContaId,
          vinculoCaptadorId,
          pacienteId: techUserId,
          medicoId: d.medicoId,
          especialidade: perfilMedico.especialidade,
          dataInicio,
          valor: perfilMedico.valor,
          // Sem `origem`: o CHECK "Consulta_origem_check" só aceita b2c/clinica.
          // A consulta do captador é identificada por captadorId.
          cobranca: "stripe",
          agendadoPorUserId: usuario.id,
          status: "em_espera",
          pago: false,
        },
        select: { id: true },
      });

      await tx.vinculoCaptadorPaciente.updateMany({
        where: { id: vinculoCaptadorId, consultaOrigemId: null },
        data: { consultaOrigemId: consulta.id },
      });

      const tokenAcesso = gerarTokenAcessoOpaco();
      const acessoConsulta = await tx.acessoConsulta.create({
        data: {
          consultaId: consulta.id,
          tokenHash: hashTokenAcesso(tokenAcesso),
          expiraEm: calcularExpiracaoAcesso(dataInicio),
        },
      });

      const linha = await tx.consulta.findUniqueOrThrow({
        where: { id: consulta.id },
        select: SELECT_CONSULTA_CAPTADOR,
      });

      return {
        linha: linha as unknown as LinhaConsultaCaptador,
        acessoConsulta,
        tokenAcesso,
        vinculo: decisao.tipo,
      } as const;
    }, OPCOES_TX_TRAVA);

    if ("conflito" in resultado) {
      return respostaComHeadersAcesso({ erro: resultado.conflito, campo: "horario" }, 409);
    }

    await registrarAudit(usuario, {
      acao: "CAPTADOR_CONSULTA_AGENDADA",
      categoria: "consulta",
      entidade: "consulta",
      entidadeId: resultado.linha.id,
      detalhes: `Captador ${perfil.id} agendou consulta ${resultado.linha.id} com médico ${d.medicoId} (vínculo: ${resultado.vinculo})`,
    });

    const dto = serializarConsultaCaptador(resultado.linha, agora);
    const linkAcesso = montarUrlAcessoConsulta(resultado.tokenAcesso, origemPublicaAcesso());
    const qrCodeDataUrl = await gerarQrCodeDataUrl(linkAcesso);
    const comprovante = montarComprovanteConsulta({
      consultaId: dto.id,
      clinicaNome: `Agendado por ${perfil.nomeExibicao}`,
      medicoNome: medico.nome,
      medicoCrm: perfilMedico.crm,
      data: dto.data,
      horario: dto.horario,
      pacienteNome: resultado.linha.pacienteSemConta?.nomeCompleto ?? d.nomeCompleto,
      linkAcesso,
      qrCodeDataUrl,
      expiraEm: resultado.acessoConsulta.expiraEm,
    });

    return respostaComHeadersAcesso({
      consulta: dto,
      comprovante,
      acesso: resumoAcessoConsulta(resultado.acessoConsulta),
    });
  } catch (erro) {
    return falhaSemCache(erro);
  }
}
