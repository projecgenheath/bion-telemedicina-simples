import { db } from "@/lib/db";
import { respostaComHeadersAcesso } from "@/lib/server/acesso-consulta";
import { exigirCaptadorAprovado } from "@/lib/server/captador-acesso";
import { falha } from "@/lib/server/http";
import { PACIENTE_DA_CARTEIRA, type ComissoesCaptadorDTO } from "@/lib/captador-repasses";
import type { StatusComissaoCaptador, StatusRepasseCaptador } from "@/lib/captadores-modelo";

/**
 * GET /api/captador/comissoes — carteira, comissões e repasses do captador logado.
 * LGPD: o nome do paciente só aparece nas consultas que o próprio captador
 * agendou; médico, especialidade, data da consulta e CPF nunca saem daqui.
 */
export async function GET() {
  try {
    const { usuario, perfil } = await exigirCaptadorAprovado();
    const dono = { captadorId: perfil.id };
    const [carteiraAtivos, carteiraReservados, somas, comissoes, repasses] = await Promise.all([
      db.vinculoCaptadorPaciente.count({ where: { ...dono, status: "ativo", expiraEm: { gt: new Date() } } }),
      db.vinculoCaptadorPaciente.count({ where: { ...dono, status: "reservado" } }),
      db.comissaoCaptador.groupBy({ by: ["status"], where: dono, _sum: { valorCentavos: true } }),
      db.comissaoCaptador.findMany({
        where: dono,
        orderBy: { criadoEm: "desc" },
        take: 100,
        select: {
          id: true,
          baseCalculoCentavos: true,
          valorCentavos: true,
          status: true,
          confirmadaEm: true,
          pagaEm: true,
          estornadaEm: true,
          consulta: { select: { agendadoPorUserId: true, captadorId: true, pacienteSemConta: { select: { nomeCompleto: true } } } },
        },
      }),
      db.repasseCaptador.findMany({
        where: { ...dono, status: { in: ["aberto", "pago"] } },
        orderBy: { criadoEm: "desc" },
        take: 50,
        select: {
          id: true,
          valorTotalCentavos: true,
          quantidadeConsultas: true,
          status: true,
          comprovanteRef: true,
          criadoEm: true,
          pagoEm: true,
        },
      }),
    ]);
    const soma = (s: StatusComissaoCaptador) => somas.find((g) => g.status === s)?._sum.valorCentavos ?? 0;

    const corpo: ComissoesCaptadorDTO = {
      resumo: {
        carteiraAtivos,
        carteiraReservados,
        aReceberCentavos: soma("confirmada"),
        pagasCentavos: soma("paga"),
        estornadasCentavos: soma("estornada"),
      },
      comissoes: comissoes.map((c) => ({
        id: c.id,
        paciente:
          (c.consulta.agendadoPorUserId === usuario.id && c.consulta.captadorId === perfil.id
            ? c.consulta.pacienteSemConta?.nomeCompleto
            : null) ?? PACIENTE_DA_CARTEIRA,
        valorConsultaCentavos: c.baseCalculoCentavos,
        valorCentavos: c.valorCentavos,
        status: c.status as StatusComissaoCaptador,
        confirmadaEm: c.confirmadaEm?.toISOString() ?? null,
        pagaEm: c.pagaEm?.toISOString() ?? null,
        estornadaEm: c.estornadaEm?.toISOString() ?? null,
      })),
      repasses: repasses.map((r) => ({
        id: r.id,
        valorTotalCentavos: r.valorTotalCentavos,
        quantidadeConsultas: r.quantidadeConsultas,
        status: r.status as StatusRepasseCaptador,
        referenciaPagamento: r.comprovanteRef,
        criadoEm: r.criadoEm.toISOString(),
        pagoEm: r.pagoEm?.toISOString() ?? null,
      })),
    };
    return respostaComHeadersAcesso(corpo);
  } catch (erro) {
    const res = falha(erro);
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
}
