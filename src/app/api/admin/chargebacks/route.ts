import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { falha, ok } from "@/lib/server/http";
import { descontoChargebackCentavos, valorTransferenciaFalhaBion } from "@/lib/server/chargeback";

/** GET — chargebacks (mais recentes primeiro), só ADMIN. */
export async function GET() {
  try {
    await exigirPapel("ADMIN");
    const [total, linhas] = await Promise.all([db.chargeback.count(), db.chargeback.findMany({
      orderBy: { criadoEm: "desc" },
      take: 200,
      select: {
        id: true, stripeDisputeId: true, consultaId: true, valorCentavos: true, taxaDisputaCentavos: true, medicoId: true, creditoPendente: true, creditoDevolvidoEm: true, creditoDevolvidoMotivo: true,
        statusStripe: true, motivoStripe: true, falhaBion: true, falhaBionMotivo: true, falhaBionEm: true, criadoEm: true,
        stripeConta: true, taxasPlataformaStatus: true, taxasPlataformaCentavos: true, taxasPlataformaReversalCentavos: true, taxasPlataformaDescontadoCentavos: true, taxasPlataformaErro: true,
        transferFalhaBionStatus: true, transferFalhaBionCentavos: true, transferFalhaBionEm: true,
        pagamento: { select: { stripeTaxaCentavos: true } },
        medico: { select: { nome: true } },
        falhaBionPor: { select: { nome: true } },
        ajustes: { select: { valorCentavos: true, repasseId: true } },
      },
    })]);
    return ok({
      total,
      chargebacks: linhas.map((c) => ({
        id: c.id,
        stripeDisputeId: c.stripeDisputeId,
        consultaId: c.consultaId,
        medico: c.medico?.nome ?? null,
        valorCentavos: c.valorCentavos,
        semMedico: !c.medicoId,
        creditoPendente: c.creditoPendente,
        creditoDevolvidoEm: c.creditoDevolvidoEm,
        creditoDevolvidoMotivo: c.creditoDevolvidoMotivo,
        taxaDisputaCentavos: c.taxaDisputaCentavos,
        descontoCentavos: descontoChargebackCentavos(c),
        statusStripe: c.statusStripe,
        motivoStripe: c.motivoStripe,
        falhaBion: c.falhaBion,
        falhaBionMotivo: c.falhaBionMotivo,
        falhaBionPor: c.falhaBionPor?.nome ?? null,
        falhaBionEm: c.falhaBionEm,
        liquidado: c.ajustes.some((a) => a.repasseId !== null),
        // Falha da BION em cobrança direta transfere dinheiro ao médico no
        // mesmo POST. O valor vai na lista para a tela mostrar antes de
        // confirmar (antes, o admin apertava sem saber quanto saía).
        transferenciaFalhaBion: {
          possivel: !!c.stripeConta && c.statusStripe === "lost",
          valorCentavos: c.transferFalhaBionCentavos ?? valorTransferenciaFalhaBion(c),
          status: c.transferFalhaBionStatus,
          enviadoEm: c.transferFalhaBionEm,
        },
        // Modo plataforma (20261127c): cobrança das taxas por reversão/desconto
        // em recebimentos; null na cobrança direta (legado).
        taxasPlataforma: c.stripeConta ? null : {
          status: c.taxasPlataformaStatus,
          valorCentavos: c.taxasPlataformaCentavos,
          reversaoCentavos: c.taxasPlataformaReversalCentavos ?? 0,
          descontadoCentavos: c.taxasPlataformaDescontadoCentavos,
          erro: c.taxasPlataformaErro,
        },
        criadoEm: c.criadoEm,
      })),
    });
  } catch (erro) {
    return falha(erro);
  }
}
