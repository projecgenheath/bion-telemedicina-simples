/**
 * Relatório de aquisição (admin): agrupa cadastros por campanha.
 *
 * Regra de atribuição: o toque de campanha mais recente (primeiro toque quando
 * não houve clique). Só entram pacientes que aceitaram a medição — quem
 * recusou não tem origem gravada e não aparece aqui.
 */

export type RegistroAquisicao = {
  campanha: string | null;
  origem: string | null;
  midia: string | null;
  criadoEm: number;
  /** Consultas pagas do paciente (coorte de aquisição). */
  consultasPagas: number;
  /** Soma em reais das consultas pagas. */
  receita: number;
};

export type LinhaAquisicao = {
  chave: string;
  rotulo: string;
  origem: string | null;
  midia: string | null;
  cadastros: number;
  pagos: number;
  receita: number;
  ultimoCadastro: number;
};

export type ResumoAquisicao = {
  linhas: LinhaAquisicao[];
  totalCadastros: number;
  totalPagos: number;
  totalReceita: number;
};

function chaveDe(r: RegistroAquisicao): string {
  if (r.campanha) return `campanha:${r.campanha}`;
  return `origem:${r.origem ?? "direto"}`;
}

function rotuloDe(r: RegistroAquisicao): string {
  if (r.campanha) return r.campanha;
  if (r.origem && r.origem !== "direto") return `${r.origem} (sem campanha)`;
  return "Direto / sem campanha";
}

export function agruparAquisicao(registros: readonly RegistroAquisicao[]): ResumoAquisicao {
  const mapa = new Map<string, LinhaAquisicao>();
  let totalPagos = 0;
  let totalReceita = 0;
  for (const r of registros) {
    const chave = chaveDe(r);
    const linha = mapa.get(chave) ?? {
      chave,
      rotulo: rotuloDe(r),
      origem: r.origem,
      midia: r.midia,
      cadastros: 0,
      pagos: 0,
      receita: 0,
      ultimoCadastro: 0,
    };
    linha.cadastros += 1;
    if (r.consultasPagas > 0) {
      linha.pagos += 1;
      totalPagos += 1;
    }
    linha.receita += Number.isFinite(r.receita) ? r.receita : 0;
    totalReceita += Number.isFinite(r.receita) ? r.receita : 0;
    linha.ultimoCadastro = Math.max(linha.ultimoCadastro, r.criadoEm);
    mapa.set(chave, linha);
  }
  const linhas = [...mapa.values()].sort(
    (a, b) => b.receita - a.receita || b.cadastros - a.cadastros || a.rotulo.localeCompare(b.rotulo, "pt-BR"),
  );
  return {
    linhas,
    totalCadastros: registros.length,
    totalPagos,
    totalReceita,
  };
}