import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { ok, falha } from "@/lib/server/http";
import {
  EVENTO_VIGENTE,
  TIPOS_EVENTO_DESFECHO,
  desfechoDaConsulta,
  liquidoDaConsulta,
  reaisParaCentavos,
} from "@/lib/server/financeiro";
import { previaDoDia, recebidosDiretoNoStripe, totalRecebidoDireto } from "@/lib/server/repasse";
import { parteReembolsoSobreMulta, valorReversaoProporcional } from "@/lib/stripe-checkout-logica";

/**
 * GET /api/medico/repasses — SOMENTE LEITURA.
 *
 * O médicoId vem só da sessão (`exigirPapel("MEDICO")`). Dois formatos,
 * escolhidos pela chave DE SERVIDOR `BION_PAGAMENTO_RETIDO === "1"`
 * (emenda do Presidente, contrato 21/11, seção 2):
 * - padrão: `modelo: "legado"` com o corpo exato da main (o médico continua
 *   vendo o repasse PIX que existe hoje);
 * - com a chave: `modelo: "plataforma"`, o formato novo do contrato
 *   (retido/transferencias/reembolsos/totais), sem os campos antigos.
 *
 * Privacidade nos dois: sem CPF, sem dados de chave PIX, sem nome de paciente.
 * O médico não vê mais cadastro nem textos de PIX (só Stripe); as colunas e o
 * repasse legado seguem no banco para o admin.
 */

type Medico = { id: string };

/** Formato antigo (main 4ce47df), inalterado até o Admin virar a cobrança. */
async function respostaLegada(medico: Medico) {
  const agora = new Date();
  const [rows, previa, diretos] = await Promise.all([
    db.repasse.findMany({
      where: { medicoId: medico.id },
      orderBy: [{ competencia: "desc" }, { fechadoEm: "desc" }],
      select: {
        id: true,
        competencia: true,
        status: true,
        brutoCentavos: true,
        comissaoCentavos: true,
        taxasCentavos: true,
        reembolsosCentavos: true,
        multasCentavos: true,
        ajustesCentavos: true,
        liquidoCentavos: true,
        fechadoEm: true,
        pagoEm: true,
        _count: { select: { itens: true } },
      },
    }),
    previaDoDia(medico.id, agora),
    recebidosDiretoNoStripe(medico.id),
  ]);
  const somaFechados = rows.filter((r) => r.status === "fechado").reduce((s, r) => s + r.liquidoCentavos, 0);
  const saldoCentavos = somaFechados + previa.totais.liquidoCentavos - previa.ajustesPendentesRestantesCentavos;
  return ok({
    modelo: "legado",
    saldoCentavos,
    aviso: "Cada repasse fechado é pago inteiro. O restante dos ajustes (reembolsos depois do fechamento) só desconta dos próximos repasses.",
    previa: {
      competencia: previa.competencia,
      corte: previa.corte,
      totais: previa.totais,
      ajustesPendentesRestantesCentavos: previa.ajustesPendentesRestantesCentavos,
      itens: previa.itens.map((i) => ({
        tipo: i.tipo,
        data: i.quando,
        brutoCentavos: i.brutoCentavos,
        comissaoCentavos: i.comissaoCentavos,
        taxasCentavos: i.taxasCentavos,
        reembolsosCentavos: i.reembolsosCentavos,
        multasCentavos: i.multasCentavos,
        liquidoCentavos: i.liquidoCentavos,
      })),
      ajustes: previa.ajustes.map((a) => ({ valorCentavos: a.valorCentavos, aplicadoCentavos: a.aplicadoCentavos })),
    },
    recebidoDiretoStripe: {
      aviso: "Valor cobrado direto na sua conta Stripe, antes da comissão da BION (15%) e da taxa do Stripe. Não entra no repasse da plataforma.",
      totais: totalRecebidoDireto(diretos),
      itens: diretos,
    },
    repasses: rows.map((r) => ({
      id: r.id,
      competencia: r.competencia,
      status: r.status,
      brutoCentavos: r.brutoCentavos,
      comissaoCentavos: r.comissaoCentavos,
      taxasCentavos: r.taxasCentavos,
      reembolsosCentavos: r.reembolsosCentavos,
      multasCentavos: r.multasCentavos,
      ajustesCentavos: r.ajustesCentavos,
      liquidoCentavos: r.liquidoCentavos,
      itens: r._count.itens,
      fechadoEm: r.fechadoEm?.toISOString() ?? null,
      pagoEm: r.pagoEm?.toISOString() ?? null,
    })),
  });
}

/** Formato do modelo de 21/11 (contrato do Presidente). */
async function respostaPlataforma(medico: Medico) {
  const [consultas, transferencias] = await Promise.all([
    db.consulta.findMany({
      where: { medicoId: medico.id, pago: true, pagamento: { status: "confirmado" } },
      select: {
        id: true,
        dataInicio: true,
        valor: true,
        status: true,
        eventos: {
          where: { tipo: { in: TIPOS_EVENTO_DESFECHO }, ...EVENTO_VIGENTE },
          select: { tipo: true, motivo: true, dataAnterior: true },
        },
        pagamento: {
          select: {
            valor: true,
            stripeTaxaCentavos: true,
            comissaoBionPct: true,
            comissaoBionCentavos: true,
            // Todas as transferências do pagamento: a consulta define o
            // "retido", e uma transferência de multa também pode ter sido
            // revertida por um reembolso (reembolso que come a multa).
            transferencias: {
              select: { id: true, tipo: true, status: true, liquidoCentavos: true, multasCentavos: true },
            },
            reembolsos: {
              select: {
                id: true,
                valorCentavos: true,
                multaCentavos: true,
                status: true,
                motivo: true,
                criadoEm: true,
                processadoEm: true,
                // Valor EXATO que o Stripe reverteu da transferência do
                // médico (migração 20261127b). Fonte do "a cargo" quando
                // existe; só o reembolso ainda não processado é projetado.
                stripeReversalValorCentavos: true,
              },
              orderBy: { criadoEm: "desc" as const },
            },
          },
        },
      },
      orderBy: { dataInicio: "desc" as const },
      take: 200,
    }),
    db.transferenciaMedico.findMany({
      where: { medicoId: medico.id },
      select: {
        id: true,
        tipo: true,
        consultaId: true,
        remarcacaoId: true,
        status: true,
        brutoCentavos: true,
        comissaoCentavos: true,
        taxasCentavos: true,
        multasCentavos: true,
        liquidoCentavos: true,
        descontoChargebackCentavos: true,
        criadaEm: true,
        enviadaEm: true,
        // Desfecho da consulta de origem para a coluna "Desfecho" do CSV.
        // Multa de remarcação não tem consulta: fica null.
        consulta: {
          select: {
            dataInicio: true,
            status: true,
            eventos: {
              where: { tipo: { in: TIPOS_EVENTO_DESFECHO }, ...EVENTO_VIGENTE },
              select: { tipo: true, motivo: true, dataAnterior: true },
            },
          },
        },
      },
      orderBy: { criadaEm: "desc" as const },
      take: 200,
    }),
  ]);

  const itens: {
    consultaId: string;
    dataInicio: string;
    valorCentavos: number;
    comissaoCentavos: number;
    taxaCentavos: number | null;
    previstoCentavos: number;
    desfecho: string;
  }[] = [];
  const reembolsos: {
    consultaId: string;
    valorCentavos: number;
    taxaNaoDevolvidaCentavos: number;
    descontadoDoMedicoCentavos: number;
    previsaoDescontoCentavos: number;
    transferidaAoMedico: boolean;
    reversaoConfirmada: boolean;
    motivo: string;
    criadoEm: string;
    processadoEm: string | null;
  }[] = [];

  for (const c of consultas) {
    const bruto = reaisParaCentavos(c.valor);
    const taxa = c.pagamento?.stripeTaxaCentavos ?? null;
    const v = liquidoDaConsulta(bruto, taxa, c.pagamento);
    const rs = c.pagamento?.reembolsos ?? [];
    const transfers = c.pagamento?.transferencias ?? [];
    // A transferência da consulta (qualquer status) tira a consulta do
    // "retido": o dinheiro já é do médico. Só a de status `enviada`, porém,
    // significa que ele RECEBEU; é ela que marca `transferidaAoMedico`.
    const transfConsulta = transfers.find((t) => t.tipo === "consulta") ?? null;
    const transfEnviada = transfConsulta?.status === "enviada" ? transfConsulta : null;
    const jaTransferido = Boolean(transfConsulta);
    const jaReembolsado = rs.some((r) => ["aprovado", "processado"].includes(r.status));
    if (!jaTransferido && !jaReembolsado) {
      itens.push({
        consultaId: c.id,
        dataInicio: c.dataInicio.toISOString(),
        valorCentavos: v.brutoCentavos,
        comissaoCentavos: v.comissaoCentavos,
        taxaCentavos: taxa,
        previstoCentavos: v.brutoCentavos - v.comissaoCentavos - v.taxaCentavos,
        desfecho: desfechoDaConsulta({ status: c.status, dataInicio: c.dataInicio, eventos: c.eventos }),
      });
    }

    // Base da proporção igual à da reversão no Stripe: o pagamento inteiro.
    const baseCobranca = reaisParaCentavos(c.pagamento?.valor ?? c.valor);
    // Transferência que a reversão do Stripe usa: a enviada do mesmo
    // pagamento (consulta primeiro; senão a multa de cancelamento). O
    // reembolso de cancelamento pode consumir a multa, caso que a regra
    // "só transferência tipo consulta" deixaria de fora.
    const transfReversao =
      transfEnviada ??
      transfers.find((t) => t.status === "enviada" && t.tipo === "multa_cancelamento") ??
      null;
    let jaRevertido = 0;
    const aprovados = rs.filter((r) => ["aprovado", "processado"].includes(r.status));
    for (const r of [...aprovados].reverse()) {
      // Fonte do "a cargo do médico": só o valor que o Stripe EFETIVAMENTE
    // reverteu (`stripeReversalValorCentavos`). Reembolso aprovado e ainda
    // não processado gera apenas PREVISÃO, fora das colunas de dinheiro; se
    // a reversão foi recusada (médico já sacou), o campo fica nulo e nada é
    // descontado — o prejuízo é da plataforma, como na auditoria da Stripe.
    const confirmado = r.stripeReversalValorCentavos;
    const descontado = confirmado !== null ? Math.max(0, confirmado) : 0;
    let previsaoDesconto = 0;
    if (confirmado === null && !r.processadoEm && transfReversao) {
      if (transfReversao.tipo === "multa_cancelamento") {
        const multaTotal = r.multaCentavos > 0 ? r.multaCentavos : 2 * transfReversao.multasCentavos;
        const valorSobre = parteReembolsoSobreMulta({
          valorReembolsoCentavos: r.valorCentavos,
          valorBaseCentavos: baseCobranca,
          multaCentavos: multaTotal,
        });
        previsaoDesconto = valorReversaoProporcional({
          liquidoCentavos: transfReversao.liquidoCentavos,
          valorReembolsoCentavos: valorSobre,
          valorBaseCentavos: multaTotal,
          jaRevertidoCentavos: jaRevertido,
        });
      } else {
        previsaoDesconto = valorReversaoProporcional({
          liquidoCentavos: transfReversao.liquidoCentavos,
          valorReembolsoCentavos: r.valorCentavos,
          valorBaseCentavos: baseCobranca,
          jaRevertidoCentavos: jaRevertido,
        });
      }
    }
    // Como a stripe.ts: o teto acumulado soma só o valor persistido.
    jaRevertido += descontado;
    reembolsos.push({
      consultaId: c.id,
      valorCentavos: r.valorCentavos,
      taxaNaoDevolvidaCentavos: c.pagamento?.stripeTaxaCentavos ?? 0,
      descontadoDoMedicoCentavos: descontado,
      previsaoDescontoCentavos: previsaoDesconto,
      transferidaAoMedico: Boolean(transfEnviada),
      reversaoConfirmada: confirmado !== null,
        motivo: r.motivo,
        criadoEm: r.criadoEm.toISOString(),
        processadoEm: r.processadoEm?.toISOString() ?? null,
      });
    }
  }
  // Mais recente primeiro dentro do bloco (contrato do CSV, 02/12).
  reembolsos.sort((a, b) => (b.processadoEm ?? b.criadoEm).localeCompare(a.processadoEm ?? a.criadoEm));

  // Totais e retido: calculados NO BANCO sobre TODAS as linhas do médico, sem o
  // corte do take: 200 (que vale só para as listas abaixo). Antes somavam só as
  // 200 mais recentes e subestimavam quem tem mais histórico.
  const consultasPagas = { medicoId: medico.id, pago: true, pagamento: { status: "confirmado" } } as const;
  const [somaTransferencias, somaReversoes, retidoRows] = await Promise.all([
    db.transferenciaMedico.aggregate({
      where: { medicoId: medico.id },
      _sum: {
        brutoCentavos: true,
        comissaoCentavos: true,
        taxasCentavos: true,
        multasCentavos: true,
        liquidoCentavos: true,
        descontoChargebackCentavos: true,
      },
    }),
    // Só o valor que o Stripe EFETIVAMENTE reverteu do médico (mesma regra do
    // "a cargo do médico" por reembolso, no laço acima).
    db.reembolso.aggregate({
      where: {
        stripeReversalValorCentavos: { gt: 0 },
        pagamento: { status: "confirmado", consulta: { medicoId: medico.id, pago: true } },
      },
      _sum: { stripeReversalValorCentavos: true },
    }),
    // Retido = consultas pagas ainda sem transferência de consulta e sem
    // reembolso aprovado/processado. A comissão arredonda por consulta, então
    // o total soma o previsto de cada uma (colunas mínimas, sem take).
    db.consulta.findMany({
      where: {
        ...consultasPagas,
        pagamento: {
          status: "confirmado",
          transferencias: { none: { tipo: "consulta" } },
          reembolsos: { none: { status: { in: ["aprovado", "processado"] } } },
        },
      },
      select: { valor: true, pagamento: { select: { stripeTaxaCentavos: true, comissaoBionPct: true, comissaoBionCentavos: true } } },
    }),
  ]);
  const st = somaTransferencias._sum;
  const reembolsosCentavos = somaReversoes._sum.stripeReversalValorCentavos ?? 0;
  const descontoChargebackCentavos = st.descontoChargebackCentavos ?? 0;
  const retidoTotalCentavos = retidoRows.reduce((acc, c) => {
    const v = liquidoDaConsulta(reaisParaCentavos(c.valor), c.pagamento?.stripeTaxaCentavos ?? null, c.pagamento);
    return acc + (v.brutoCentavos - v.comissaoCentavos - v.taxaCentavos);
  }, 0);

  return ok({
    modelo: "plataforma",
    retido: {
      aviso: "O valor é cobrado na marcação e fica na conta da BION até a consulta ser realizada.",
      totalCentavos: retidoTotalCentavos,
      itens,
    },
    // `previsaoBanco` fica null: depende do calendário de payout da Stripe,
    // que não é gravado no banco. Não inventar data.
    transferencias: transferencias.map((t) => ({
      id: t.id,
      tipo: t.tipo,
      consultaId: t.consultaId,
      remarcacaoId: t.remarcacaoId,
      status: t.status,
      brutoCentavos: t.brutoCentavos,
      comissaoCentavos: t.comissaoCentavos,
      taxasCentavos: t.taxasCentavos,
      multasCentavos: t.multasCentavos,
      liquidoCentavos: t.liquidoCentavos,
      descontoChargebackCentavos: t.descontoChargebackCentavos,
      criadaEm: t.criadaEm.toISOString(),
      enviadaEm: t.enviadaEm?.toISOString() ?? null,
      previsaoBanco: null,
      desfecho: t.consulta
        ? desfechoDaConsulta({
            status: t.consulta.status,
            dataInicio: t.consulta.dataInicio,
            eventos: t.consulta.eventos,
          })
        : null,
      consultaDataInicio: t.consulta?.dataInicio.toISOString() ?? null,
    })),
    reembolsos,
    totais: {
      brutoCentavos: st.brutoCentavos ?? 0,
      comissaoCentavos: st.comissaoCentavos ?? 0,
      taxasCentavos: st.taxasCentavos ?? 0,
      multasCentavos: st.multasCentavos ?? 0,
      reembolsosCentavos,
      // O líquido total também abate o desconto de chargeback; a tela já
      // mostrava líquido − desconto, o total não (correção 2 do Jurídico).
      descontoChargebackCentavos,
      liquidoCentavos: (st.liquidoCentavos ?? 0) - reembolsosCentavos - descontoChargebackCentavos,
    },
    aviso: "A BION fica com 15%. A taxa do cartão sai do médico, inclusive no reembolso. O depósito no banco segue o calendário da Stripe.",
  });
}

export async function GET() {
  try {
    const medico = await exigirPapel("MEDICO");
    return process.env.BION_PAGAMENTO_RETIDO === "1" ? await respostaPlataforma(medico) : await respostaLegada(medico);
  } catch (erro) {
    return falha(erro);
  }
}
