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
  classificarPagina,
  diaEmSaoPaulo,
  hashFbclid,
  inicioDoPeriodo,
  perfisDaContagem,
  periodoDeVisitas,
  podeAtribuir,
  rotuloDaPagina,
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
  { criadoEm: new Date("2026-12-14T10:00:00Z"), origem: "facebook", campanha: "bion-pacientes", pagina: "/" },
  { criadoEm: new Date("2026-12-14T11:00:00Z"), origem: "facebook", campanha: "bion-pacientes", pagina: "/p/perfil-um" },
  { criadoEm: new Date("2026-12-14T12:00:00Z"), origem: "google", campanha: null, pagina: "outra" },
  { criadoEm: new Date("2026-11-01T12:00:00Z"), origem: "facebook", campanha: "bion-pacientes", pagina: "/" },
];
const g = agruparVisitas(linhas, inicioDoPeriodo(30, new Date("2026-12-14T18:00:00Z")));
igual("total de 30 dias ignora o que venceu", g.total, 3);
igual("campanha com visita", g.porCampanha[0], { campanha: "bion-pacientes", origem: "facebook", visitas: 2 });
igual("sem UTM aparece como null", g.porCampanha[1], { campanha: null, origem: "google", visitas: 1 });
igual("origem também é contada", g.porOrigem, [
  { origem: "facebook", visitas: 2 },
  { origem: "google", visitas: 1 },
]);
igual("página é contada sem juntar com pessoa", g.porPagina, [
  { pagina: "/", visitas: 1 },
  { pagina: "/p/perfil-um", visitas: 1 },
  { pagina: "outra", visitas: 1 },
]);
igual("perfis da contagem só pegam /p/", perfisDaContagem(g.porPagina), ["perfil-um"]);

// Atribuicao no aceite: na mesma linha, so dentro da janela e so uma vez
const agoraAtrib = new Date("2026-12-14T15:00:00Z");
igual("linha nova aceita atribuicao", podeAtribuir({ criadoEm: new Date("2026-12-14T14:30:00Z"), fbclidHash: null }, agoraAtrib), true);
igual("linha com hash nao reescreve", podeAtribuir({ criadoEm: new Date("2026-12-14T14:59:00Z"), fbclidHash: "abc" }, agoraAtrib), false);
igual("linha antiga nao aceita atribuicao", podeAtribuir({ criadoEm: new Date("2026-12-14T12:00:00Z"), fbclidHash: null }, agoraAtrib), false);
igual("linha no limite da janela aceita", podeAtribuir({ criadoEm: new Date("2026-12-14T14:00:00Z"), fbclidHash: null }, agoraAtrib), true);
igual("linha do futuro nao aceita", podeAtribuir({ criadoEm: new Date("2026-12-14T15:10:00Z"), fbclidHash: null }, agoraAtrib), false);

// Retenção de 90 dias
const corte = cortesRetencao(new Date("2026-12-14T06:00:00Z"));
igual("corte de visita é 90 dias", Math.round((new Date("2026-12-14T06:00:00Z").getTime() - corte.visitas.getTime()) / 86_400_000), DIAS_RETENCAO_VISITA);

// Entradas estranhas não quebram nem gravam lixo
igual("período válido de 7", periodoDeVisitas("7"), 7);
igual("período válido de 90", periodoDeVisitas("90"), 90);
igual("período inválido cai em 30", periodoDeVisitas("999"), 30);
igual("período ausente cai em 30", periodoDeVisitas(null), 30);
igual("home e a landing", classificarPagina("/"), { tipo: "landing" });
igual("home com UTM continua landing", classificarPagina("/?utm_source=facebook"), { tipo: "landing" });
igual("perfil vira perfil", classificarPagina("/p/perfil-um"), { tipo: "perfil", id: "perfil-um" });
igual("agendar do perfil conta no mesmo perfil", classificarPagina("/p/perfil-um/agendar"), { tipo: "perfil", id: "perfil-um" });
igual("perfil com query perde a query", classificarPagina("/p/perfil-um?fbclid=abc"), { tipo: "perfil", id: "perfil-um" });
igual("URL inteira nao passa", classificarPagina("https://site.com/p/perfil-um"), { tipo: "outra" });
igual("id fora do formato nao passa", classificarPagina("/p/id com espaco"), { tipo: "outra" });
igual("id curto demais nao passa", classificarPagina("/p/abc"), { tipo: "outra" });
igual("perfil com subcaminho estranho nao passa", classificarPagina("/p/perfil-um/qualquer"), { tipo: "outra" });
igual("outra area do app nao passa", classificarPagina("/paciente"), { tipo: "outra" });
igual("javascript nao passa", classificarPagina("javascript:alert(1)"), { tipo: "outra" });
igual("perfil so grava com id confirmado", rotuloDaPagina({ tipo: "perfil", id: "x" }, "x"), "/p/x");
igual("perfil sem confirmacao vira outra", rotuloDaPagina({ tipo: "perfil", id: "x" }, null), "outra");
igual("landing grava a barra", rotuloDaPagina({ tipo: "landing" }), "/");
igual("texto curto colapsa espaço", textoCurto("  bion   pacientes  "), "bion pacientes");
igual("texto vazio vira null", textoCurto("   "), null);
igual("número vira null", textoCurto(42), null);

console.log(`\nvisitas-logica: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
