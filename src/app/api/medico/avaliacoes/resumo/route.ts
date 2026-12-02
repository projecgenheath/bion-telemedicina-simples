import { db } from "@/lib/db";
import { exigirPapel } from "@/lib/server/auth";
import { ok, falha } from "@/lib/server/http";
import { notaReal } from "@/lib/server/notas-medico";
import { resumoDeContagens } from "@/lib/avaliacoes-resumo";

/**
 * GET /api/medico/avaliacoes/resumo — SOMENTE LEITURA.
 *
 * M-09 da auditoria do app do médico: o bootstrap devolve no máximo 200
 * avaliações por conta, e a tela "Suas avaliações" calculava total, média,
 * distribuição e subnotas só sobre essas 200. Aqui a conta é feita no banco,
 * sobre TODAS as avaliações do médico da sessão:
 *  - total e média vêm de `notaReal` — a MESMA fonte do perfil público
 *    (notas-medico.ts), para as duas telas não divergirem no arredondamento;
 *  - `groupBy(nota)` dá a distribuição de estrelas;
 *  - 3 agregados dão a média de cada subnota, só sobre quem avaliou.
 * Nada é gravado e nenhum dado de paciente é devolvido — só números.
 * Acesso: só MEDICO, e o id vem da sessão (nunca de query/body).
 */
export async function GET() {
  try {
    const medico = await exigirPapel("MEDICO");
    const doMedico = { medicoId: medico.id };
    const naFaixa = { gte: 1, lte: 5 };

    const [nota, porNota, pontualidade, atencao, clareza] = await Promise.all([
      notaReal(medico.id),
      db.avaliacao.groupBy({ by: ["nota"], where: doMedico, _count: { _all: true } }),
      db.avaliacao.aggregate({
        where: { ...doMedico, pontualidade: naFaixa },
        _avg: { pontualidade: true },
      }),
      db.avaliacao.aggregate({
        where: { ...doMedico, atencao: naFaixa },
        _avg: { atencao: true },
      }),
      db.avaliacao.aggregate({
        where: { ...doMedico, clareza: naFaixa },
        _avg: { clareza: true },
      }),
    ]);

    return ok({
      resumo: resumoDeContagens(
        nota,
        porNota.map((g) => ({ nota: g.nota, total: g._count._all })),
        {
          pontualidade: pontualidade._avg.pontualidade,
          atencao: atencao._avg.atencao,
          clareza: clareza._avg.clareza,
        },
      ),
    });
  } catch (erro) {
    return falha(erro);
  }
}