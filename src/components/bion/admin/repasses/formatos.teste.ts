/**
 * Testes das regras da tela de Repasses (funções puras).
 * Rodar: bun src/components/bion/admin/repasses/formatos.teste.ts  (também com TZ=UTC e TZ=Asia/Tokyo)
 * As mensagens abaixo são cópias literais de src/lib/server/repasse.ts (ERRO_*),
 * src/lib/server/http.ts (ERRO_JA_REPASSADO) e src/app/api/admin/repasses/[id]/route.ts.
 */
import {
  agruparPorCompetencia,
  formatarDocumento,
  resumoFechamento,
  rotuloItem,
  validarCompetencia,
} from "./formatos";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const a = JSON.stringify(obtido).replace(/\u00a0/g, " ");
  const b = JSON.stringify(esperado);
  if (a === b) ok++;
  else {
    falhas++;
    console.error(`✗ ${nome}\n   obtido:   ${a}\n   esperado: ${b}`);
  }
}

// Documentos e chaves
igual("cpf", formatarDocumento("12345678901"), "123.456.789-01");
igual("cnpj numérico", formatarDocumento("12345678000199"), "12.345.678/0001-99");
igual("cnpj alfanumérico", formatarDocumento("12abc34501de35"), "12.ABC.345/01DE-35");
igual("cnpj já formatado", formatarDocumento("12.345.678/0001-99"), "12.345.678/0001-99");
igual("documento estranho", formatarDocumento("abc"), "abc");
igual("documento vazio", formatarDocumento(null), "—");

// Fechar agora (mesma regra do servidor; minutos desde 00:00 SP — B-30: 23:30)
igual("competência ontem", validarCompetencia("2026-10-03", "2026-10-04", 14 * 60), null);
igual(
  "competência hoje antes das 23:30",
  validarCompetencia("2026-10-04", "2026-10-04", 22 * 60),
  "O dia de hoje só pode ser fechado a partir das 23:30 (depois do prazo de desfecho).",
);
igual("competência hoje às 23:00 ainda não", validarCompetencia("2026-10-04", "2026-10-04", 23 * 60), "O dia de hoje só pode ser fechado a partir das 23:30 (depois do prazo de desfecho).");
igual("competência hoje às 23:30", validarCompetencia("2026-10-04", "2026-10-04", 23 * 60 + 30), null);
igual("competência futura", validarCompetencia("2026-10-05", "2026-10-04", 23 * 60 + 30), "Não dá para fechar um dia que ainda não chegou.");
igual("competência inválida", validarCompetencia("2026-13-40", "2026-10-04", 10 * 60), "Use uma data real.");
igual("competência vazia", validarCompetencia("", "2026-10-04", 10 * 60), "Use uma data real.");
igual(
  "resumo fechamento",
  resumoFechamento([
    { medicoId: "a", situacao: "fechado", liquidoCentavos: 1000, itens: 2 },
    { medicoId: "b", situacao: "fechado", liquidoCentavos: 500, itens: 1 },
    { medicoId: "c", situacao: "ja_fechado", repasseId: "r" },
    { medicoId: "d", situacao: "sem_itens" },
    { medicoId: "e", situacao: "erro", erro: "falhou" },
  ]),
  { fechado: 2, ja_fechado: 1, sem_itens: 1, erro: 1, liquidoCentavos: 1500 },
);
igual(
  "agrupar por competência",
  agruparPorCompetencia([
    { id: 1, competencia: "2026-10-02" },
    { id: 2, competencia: "2026-10-03" },
    { id: 3, competencia: "2026-10-02" },
  ]).map((g) => [g.competencia, g.itens.map((i) => i.id)]),
  [
    ["2026-10-02", [1, 3]],
    ["2026-10-03", [2]],
  ],
);

igual("rotuloItem renovacao", rotuloItem("renovacao"), "Renovação de receita");
igual("rotuloItem consulta", rotuloItem("consulta"), "Consulta");
console.log(`${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);
