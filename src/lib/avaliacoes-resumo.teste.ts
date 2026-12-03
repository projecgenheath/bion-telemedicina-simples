/**
 * Testes do resumo exato das avaliações (M-09 da auditoria).
 * Rodar: bun src/lib/avaliacoes-resumo.teste.ts
 */
import { distribuicaoDeContagens, resumoDeContagens } from "./avaliacoes-resumo";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const a = JSON.stringify(obtido);
  const b = JSON.stringify(esperado);
  if (a === b) ok++;
  else {
    falhas++;
    console.log(`FALHA ${nome}: obtido ${a} - esperado ${b}`);
  }
}

const semSubnotas = { pontualidade: null, atencao: null, clareza: null };

igual("sem avaliações", resumoDeContagens({ avaliacao: 0, numAvaliacoes: 0 }, [], semSubnotas), {
  total: 0,
  media: null,
  distribuicao: [0, 0, 0, 0, 0],
  pontualidade: null,
  atencao: null,
  clareza: null,
});

igual(
  "contagem por estrela",
  distribuicaoDeContagens([
    { nota: 5, total: 2 },
    { nota: 4, total: 1 },
  ]),
  [0, 0, 0, 1, 2],
);

igual(
  "ordenar as linhas não muda o resultado",
  distribuicaoDeContagens([
    { nota: 3, total: 4 },
    { nota: 5, total: 1 },
  ]),
  [0, 0, 4, 0, 1],
);

// Nota fora de 1–5 não entra nas barras, igual ao cliente.
igual(
  "nota fora da faixa some das barras",
  distribuicaoDeContagens([
    { nota: 4, total: 1 },
    { nota: 9, total: 2 },
    { nota: 0, total: 1 },
  ]),
  [0, 0, 0, 1, 0],
);

// Total e média vêm de notaReal (a mesma fonte do perfil público), não são
// recalculados aqui.
igual(
  "total e média vêm de notaReal",
  resumoDeContagens({ avaliacao: 4.7, numAvaliacoes: 350 }, [{ nota: 5, total: 200 }], {
    pontualidade: 4.5,
    atencao: 5,
    clareza: null,
  }),
  {
    total: 350,
    media: 4.7,
    distribuicao: [0, 0, 0, 0, 200],
    pontualidade: 4.5,
    atencao: 5,
    clareza: null,
  },
);

igual(
  "sem avaliações: média nula mesmo com nota 0",
  resumoDeContagens({ avaliacao: 0, numAvaliacoes: 0 }, [{ nota: 0, total: 0 }], semSubnotas),
  { total: 0, media: null, distribuicao: [0, 0, 0, 0, 0], pontualidade: null, atencao: null, clareza: null },
);

console.log(`\n${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);