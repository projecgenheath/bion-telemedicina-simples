/**
 * Testes do contador de visita da landing (lib/visitas-logica.ts).
 * Rodar: bun test ./src/lib/visitas-logica.teste.ts
 *
 * O que este arquivo protege: sem sal do dia o `fbclid` não pode virar hash
 * (tem que ir `null`), o `fbclid` nunca volta igual de um dia para o outro, e a
 * contagem não pode virar lista de pessoas nem esquecer o corte de 90 dias.
 */
import { cortesRetencao } from "./retencao-logica";
import {
  DIAS_RETENCAO_VISITA,
  agruparVisitas,
  diaEmSaoPaulo,
  hashFbclid,
  inicioDoPeriodo,
  paginaLimpa,
  periodoDeVisitas,
  salDoDia,
  textoCurto,
} from "./visitas-logica";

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

const dia14 = new Date("2026-12-14T15:00:00Z");
const dia15 = new Date("2026-12-15T15:00:00Z");
const segredo = "segredo-de-teste";

// Sal do dia
const sal1 = salDoDia(dia14, segredo);
igual("sal muda a cada dia", sal1 !== salDoDia(dia15, segredo), true);
igual("sal é estável no mesmo dia", sal1, salDoDia(dia14, segredo));
igual("dia é de São Paulo", diaEmSaoPaulo(new Date("2026-12-15T02:00:00Z")), "2026-12-14");

// fbclid só como hash, e só com consentimento + sal
const h1 = hashFbclid("abc123", sal1);
igual("mesmo dia devolve o mesmo hash", h1, hashFbclid("abc123", sal1));
igual("dia seguinte devolve outro hash", h1 !== hashFbclid("abc123", salDoDia(dia15, segredo)), true);
igual("sem sal não grava nada", hashFbclid("abc123", null), null);
igual("sem fbclid não grava nada", hashFbclid(null, sal1), null);
igual("fbclid vazio não grava nada", hashFbclid("   ", sal1), null);
igual("hash não é o fbclid cru", h1?.includes("abc123"), false);

// Contagem por campanha, nunca por pessoa
const linhas = [
  { criadoEm: new Date("2026-12-14T10:00:00Z"), origem: "facebook", campanha: "bion-pacientes" },
  { criadoEm: new Date("2026-12-14T11:00:00Z"), origem: "facebook", campanha: "bion-pacientes" },
  { criadoEm: new Date("2026-12-14T12:00:00Z"), origem: "google", campanha: null },
  { criadoEm: new Date("2026-11-01T12:00:00Z"), origem: "facebook", campanha: "bion-pacientes" },
];
const g = agruparVisitas(linhas, inicioDoPeriodo(30, new Date("2026-12-14T18:00:00Z")));
igual("total de 30 dias ignora o que venceu", g.total, 3);
igual("campanha com visita", g.porCampanha[0], { campanha: "bion-pacientes", origem: "facebook", visitas: 2 });
igual("sem UTM aparece como null", g.porCampanha[1], { campanha: null, origem: "google", visitas: 1 });
igual("origem também é contada", g.porOrigem, [
  { origem: "facebook", visitas: 2 },
  { origem: "google", visitas: 1 },
]);

// Retenção de 90 dias
const corte = cortesRetencao(new Date("2026-12-14T06:00:00Z"));
igual("corte de visita é 90 dias", Math.round((new Date("2026-12-14T06:00:00Z").getTime() - corte.visitas.getTime()) / 86_400_000), DIAS_RETENCAO_VISITA);

// Entradas estranhas não quebram nem gravam lixo
igual("período válido de 7", periodoDeVisitas("7"), 7);
igual("período válido de 90", periodoDeVisitas("90"), 90);
igual("período inválido cai em 30", periodoDeVisitas("999"), 30);
igual("período ausente cai em 30", periodoDeVisitas(null), 30);
igual("página sem query", paginaLimpa("/?utm_source=facebook"), "/");
igual("página fora do padrão vira /", paginaLimpa("javascript:alert(1)"), "/");
igual("texto curto colapsa espaço", textoCurto("  bion   pacientes  "), "bion pacientes");
igual("texto vazio vira null", textoCurto("   "), null);
igual("número vira null", textoCurto(42), null);

console.log(`\nvisitas-logica: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
