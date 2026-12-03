/**
 * Resumo EXATO das avaliações de um médico — M-09 da auditoria do app do
 * médico. O bootstrap entrega no máximo 200 avaliações por conta (teto M8);
 * até aqui a tela "Suas avaliações" calculava total, média, distribuição e
 * subnotas SÓ sobre essas 200, então acima de 200 o perfil mostrava número e
 * média errados.
 *
 * Este módulo é PURO (sem Prisma, sem React). A distribuição é UMA definição
 * só, usada pelo resumo do servidor e pelo resumo da lista no cliente
 * (`metricas.ts`). O total e a média NÃO são recalculados aqui: vêm de
 * `notaReal` (notas-medico.ts), a MESMA fonte do perfil público — assim a
 * tela do médico e o que o paciente vê não divergem no arredondamento.
 */

/** Mesmo formato de `NotaReal` (src/lib/server/notas-medico.ts). */
export type NotaResumo = {
  avaliacao: number;
  numAvaliacoes: number;
};

export type ResumoAvaliacoesExato = {
  total: number;
  /** Média da nota geral (null sem avaliações). */
  media: number | null;
  /** Índice 0 = 1 estrela … índice 4 = 5 estrelas. */
  distribuicao: [number, number, number, number, number];
  pontualidade: number | null;
  atencao: number | null;
  clareza: number | null;
};

/** Uma linha do groupBy do Prisma: nota bruta e quantas avaliações têm essa nota. */
export type ContagemNota = { nota: number; total: number };

export type MediasSubnotas = {
  pontualidade: number | null;
  atencao: number | null;
  clareza: number | null;
};

/**
 * Contagem por estrela. Nota arredondada (o banco guarda Int 1–5; o
 * arredondamento espelha o cliente) e só 1 a 5 entram nas barras.
 */
export function distribuicaoDeContagens(
  porNota: readonly ContagemNota[],
): ResumoAvaliacoesExato["distribuicao"] {
  const distribuicao: ResumoAvaliacoesExato["distribuicao"] = [0, 0, 0, 0, 0];
  for (const c of porNota) {
    const total = Math.trunc(Number(c.total));
    if (!Number.isFinite(total) || total <= 0) continue;
    const nota = Math.round(Number(c.nota));
    if (nota >= 1 && nota <= 5) distribuicao[nota - 1] += total;
  }
  return distribuicao;
}

export function resumoDeContagens(
  nota: NotaResumo,
  porNota: readonly ContagemNota[],
  medias: MediasSubnotas,
): ResumoAvaliacoesExato {
  return {
    total: nota.numAvaliacoes,
    media: nota.numAvaliacoes > 0 ? nota.avaliacao : null,
    distribuicao: distribuicaoDeContagens(porNota),
    pontualidade: medias.pontualidade,
    atencao: medias.atencao,
    clareza: medias.clareza,
  };
}