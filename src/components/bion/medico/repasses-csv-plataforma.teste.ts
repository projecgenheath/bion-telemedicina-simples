/**
 * Testes do CSV de repasses no modelo plataforma (funções puras).
 * Formato: C:\Users\Alisson\OpenBot\Shared\especificacao-csv-repasses-plataforma-2026-12-02.md
 * Rodar: bun src/components/bion/medico/repasses-csv-plataforma.teste.ts
 */
import {
  CABECALHO_REPASSES_PLATAFORMA_CSV,
  csvRepassesPlataforma,
  diaExportacaoSaoPaulo,
  nomeCsvRepassesPlataforma,
  type DadosCsvPlataforma,
} from "./repasses-csv-plataforma";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const a = JSON.stringify(obtido);
  const b = JSON.stringify(esperado);
  if (a === b) ok++;
  else {
    falhas++;
    console.log(`FALHA ${nome}: obtido ${a} — esperado ${b}`);
  }
}
function contem(nome: string, texto: string, trecho: string) {
  igual(nome, texto.includes(trecho), true);
}
function naoContem(nome: string, texto: string, trecho: string) {
  igual(nome, texto.includes(trecho), false);
}

/** Células de uma linha CSV (aspas e vírgula dentro de campo). */
function celulas(linha: string): string[] {
  const out: string[] = [];
  let atual = "";
  let dentro = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (ch === '"') {
      if (dentro && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else dentro = !dentro;
    } else if (ch === "," && !dentro) {
      out.push(atual);
      atual = "";
    } else atual += ch;
  }
  out.push(atual);
  return out;
}

/** "1.234,56" -> 1234.56; vazio -> 0. */
function numeroCsv(s: string): number {
  const t = s.trim();
  if (!t) return 0;
  return Number(t.replace(/\./g, "").replace(",", "."));
}

const dados: DadosCsvPlataforma = {
  retido: {
    aviso: "",
    totalCentavos: 13500,
    itens: [
      {
        consultaId: "consulta-retida-1",
        dataInicio: "2026-12-02T17:00:00.000Z",
        valorCentavos: 15000,
        comissaoCentavos: 1500,
        taxaCentavos: null,
        previstoCentavos: 13500,
        desfecho: "sem_desfecho",
      },
    ],
  },
  transferencias: [
    {
      id: "trf-consulta-1",
      tipo: "consulta",
      consultaId: "consulta-1",
      remarcacaoId: null,
      status: "enviada",
      brutoCentavos: 15000,
      comissaoCentavos: 1500,
      taxasCentavos: 700,
      multasCentavos: 0,
      liquidoCentavos: 12800,
      descontoChargebackCentavos: 300,
      criadaEm: "2026-12-01T17:00:00.000Z",
      enviadaEm: "2026-12-01T17:05:00.000Z",
      previsaoBanco: null,
      desfecho: "realizada",
      consultaDataInicio: "2026-12-01T16:00:00.000Z",
    },
    {
      id: "trf-multa-1",
      tipo: "multa_remarcacao",
      consultaId: null,
      remarcacaoId: "rem-1",
      status: "pendente",
      brutoCentavos: 0,
      comissaoCentavos: 0,
      taxasCentavos: 200,
      multasCentavos: 5000,
      liquidoCentavos: 4800,
      descontoChargebackCentavos: 0,
      criadaEm: "2026-12-01T18:00:00.000Z",
      enviadaEm: null,
      previsaoBanco: null,
      desfecho: null,
      consultaDataInicio: null,
    },
  ],
  reembolsos: [
    {
      consultaId: "consulta-2",
      valorCentavos: 15000,
      taxaNaoDevolvidaCentavos: 700,
      descontadoDoMedicoCentavos: 0,
      previsaoDescontoCentavos: 0,
      transferidaAoMedico: false,
      reversaoConfirmada: true,
      motivo: "falta_paciente",
      criadoEm: "2026-12-02T12:00:00.000Z",
      processadoEm: "2026-12-02T12:10:00.000Z",
    },
    {
      consultaId: "consulta-1",
      valorCentavos: 15000,
      taxaNaoDevolvidaCentavos: 700,
      descontadoDoMedicoCentavos: 12800,
      previsaoDescontoCentavos: 0,
      transferidaAoMedico: true,
      reversaoConfirmada: true,
      motivo: "falha_tecnica",
      criadoEm: "2026-12-01T20:00:00.000Z",
      processadoEm: "2026-12-01T20:10:00.000Z",
    },
  ],
  totais: {
    brutoCentavos: 15000,
    comissaoCentavos: 1500,
    taxasCentavos: 900,
    multasCentavos: 5000,
    reembolsosCentavos: 12800,
    descontoChargebackCentavos: 300,
    liquidoCentavos: 4500,
  },
};

const csv = csvRepassesPlataforma(dados);
const linhas = csv.replace(/^\uFEFF/, "").split("\n");

/* ---------- estrutura ---------- */
igual("18 colunas no cabeçalho", CABECALHO_REPASSES_PLATAFORMA_CSV.length, 18);
igual(
  "cabeçalho na ordem do Jurídico",
  CABECALHO_REPASSES_PLATAFORMA_CSV[13] + "|" + CABECALHO_REPASSES_PLATAFORMA_CSV[16],
  "Reembolsos a cargo do médico (R$)|Líquido (R$)",
);
igual("tem BOM", csv.startsWith("\uFEFF"), true);
igual("sem linha em branco", linhas.some((l) => l.trim() === ""), false);
igual("1 cabeçalho + 1 retido + 2 transferências + 2 reembolsos + 5 totais", linhas.length, 11);
igual("cabeçalho", linhas[0], CABECALHO_REPASSES_PLATAFORMA_CSV.join(","));
igual("toda linha tem 18 células", linhas.filter((l) => celulas(l).length !== 18).length, 0);

/* ---------- retido ---------- */
contem("retido previsto", linhas[1], "Previsto");
contem("retido id completo", linhas[1], "consulta-retida-1");
contem("retido desfecho", linhas[1], "Sem desfecho");
contem("retido sem taxa avisa", linhas[1], "taxa do cartão ainda não informada");
contem("retido líquido", linhas[1], "135,00");

/* ---------- transferências ---------- */
contem("transferência consulta", linhas[2], "Enviado");
contem("transferência desfecho", linhas[2], "Realizada");
contem("transferência desconta chargeback", linhas[2], "125,00");
contem("transferência taxa", linhas[2], "7,00");
contem("transferência desconto", linhas[2], "3,00");
contem("multa pendente", linhas[3], "Pendente");
contem("multa remarcação id", linhas[3], "rem-1");
contem("multa sem desfecho", linhas[3].split(",")[3], "");
contem("multa líquido", linhas[3], "48,00");

/* ---------- reembolsos ---------- */
contem("reembolso sem transferência: 0 sem -0", linhas[4], "0,00");
contem("reembolso sem transferência avisa", linhas[4], "consulta não transferida ao médico; sem valor a descontar");
contem("reembolso com transferência", linhas[5], "Reembolsado");
contem("reembolso motivo traduzido", linhas[5], "Falha técnica");
contem("reembolso a cargo", linhas[5], "128,00");
contem("reembolso líquido negativo", linhas[5], "-128,00");

/* ---------- reembolso aprovado e ainda não processado ---------- */
const csvAprovado = csvRepassesPlataforma({
  ...dados,
  reembolsos: [
    {
      ...dados.reembolsos![1],
      processadoEm: null,
      reversaoConfirmada: false,
      descontadoDoMedicoCentavos: 0,
      previsaoDescontoCentavos: 12800,
    },
  ],
}).replace(/^\uFEFF/, "").split("\n");
const aprovado = csvAprovado[4];
contem("aprovado usa a data de criação", aprovado, "01/12/2026");
contem("aprovado avisa não processado", aprovado, "reembolso aprovado, ainda não processado");
contem("aprovado avisa reversão prevista", aprovado, "reversão prevista de R$ 128,00 ainda não confirmada");
igual("aprovado não desconta na coluna 14", celulas(aprovado)[13], "0,00");
igual("aprovado não desconta no líquido", celulas(aprovado)[16], "0,00");
contem("total de reembolsos não inclui previsão", csvAprovado[8], "não entra neste total");
igual("aprovado não entra no total 4", celulas(csvAprovado[8])[13], "0,00");

/* ---------- reembolso processado sem reversão efetivada ---------- */
const csvSemReversao = csvRepassesPlataforma({
  ...dados,
  reembolsos: [
    {
      ...dados.reembolsos![1],
      processadoEm: "2026-12-01T20:10:00.000Z",
      reversaoConfirmada: false,
      descontadoDoMedicoCentavos: 0,
      previsaoDescontoCentavos: 0,
    },
  ],
}).replace(/^\uFEFF/, "").split("\n")[4];
igual("sem reversão não desconta", celulas(csvSemReversao)[13], "0,00");
contem("sem reversão avisa a conciliar", csvSemReversao, "reversão não efetivada; a conciliar");

/* ---------- totais ---------- */
contem("total retido", linhas[6], "Total retido (previsto — não recebido)");
contem("total retido não soma no recebido", linhas[6], "135,00");
contem("total transferências", linhas[7], "Total das transferências (todos os status)");
contem("total transferências líquido", linhas[7], "173,00");
contem("total enviado", linhas[8], "Total efetivamente enviado (Enviado + Descontada)");
contem("total enviado só enviada/descontada", linhas[8], "125,00");
contem("total reembolsos a cargo", linhas[9], "Total de reembolsos a cargo do médico");
contem("total reembolsos a cargo valor", linhas[9], "128,00");
contem("total líquido recebido", linhas[10], "Total líquido recebido");
contem("total líquido recebido = enviado - cargo", linhas[10], "-3,00");

/* ---------- regra de ouro em laço (líquido = bruto - comissão - taxa + multas - desconto - cargo) ---------- */
let regraOk = 0;
let regraFalhas = 0;
for (const l of linhas.slice(1)) {
  const c = celulas(l);
  if (c[1].startsWith("Total ")) continue;
  const esperado =
    numeroCsv(c[8]) - numeroCsv(c[9]) - numeroCsv(c[11]) + numeroCsv(c[14]) - numeroCsv(c[15]) - numeroCsv(c[13]);
  const obtido = numeroCsv(c[16]);
  if (Math.abs(esperado - obtido) < 0.005) regraOk++;
  else {
    regraFalhas++;
    console.log(`FALHA regra de ouro em "${c[1]}": ${esperado} != ${obtido}`);
  }
}
igual("regra de ouro fecha em todas as linhas", regraFalhas, 0);
igual("regra de ouro conferiu as 5 linhas de dados", regraOk, 5);

/* ---------- totais do CSV contra o wire ---------- */
const t2 = celulas(linhas[7]);
const t4 = celulas(linhas[9]);
igual("total 2 bruto = totais", numeroCsv(t2[8]), dados.totais!.brutoCentavos / 100);
igual("total 2 comissão = totais", numeroCsv(t2[9]), dados.totais!.comissaoCentavos / 100);
igual("total 2 taxa = totais", numeroCsv(t2[11]), dados.totais!.taxasCentavos / 100);
igual("total 2 multas = totais", numeroCsv(t2[14]), dados.totais!.multasCentavos / 100);
igual("total 2 desconto = totais", numeroCsv(t2[15]), dados.totais!.descontoChargebackCentavos / 100);
igual("total 4 = totais.reembolsos", numeroCsv(t4[13]), dados.totais!.reembolsosCentavos / 100);
igual(
  "total 2 - total 4 = totais.líquido",
  numeroCsv(t2[16]) - numeroCsv(t4[13]),
  dados.totais!.liquidoCentavos / 100,
);

/* ---------- guarda de fórmula ---------- */
const comFormula = csvRepassesPlataforma({
  ...dados,
  reembolsos: [
    {
      ...dados.reembolsos![0],
      motivo: "=HYPERLINK(\"http://x\")",
    },
  ],
});
contem("fórmula neutralizada em texto", comFormula, "'=HYPERLINK");
naoContem("número negativo não ganha apóstrofo", comFormula, "'-");

/* ---------- nome do arquivo ---------- */
igual("dia da exportação em SP", diaExportacaoSaoPaulo(new Date("2026-12-03T02:00:00.000Z")), "2026-12-02");
igual("nome do arquivo", nomeCsvRepassesPlataforma(new Date("2026-12-02T15:00:00.000Z")), "bion-repasses-plataforma-2026-12-02.csv");

console.log(`${falhas === 0 ? "OK" : "FALHOU"}: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);