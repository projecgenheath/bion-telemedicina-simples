/**
 * Preferências da conta (nuvem ↔ aparelho). Rodar: bun src/lib/preferencias-conta-logica.teste.ts
 */
import { normalizarPreferencias, planejarSincronizacao, chavesDoPapel } from "./preferencias-conta-logica";

let ok = 0;
let falhas = 0;
function igual(nome: string, atual: unknown, esperado: unknown) {
  if (JSON.stringify(atual) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`✗ ${nome}\n  atual:    ${JSON.stringify(atual)}\n  esperado: ${JSON.stringify(esperado)}`);
  }
}

const grade = { inicio: "08:00", fim: "12:00", duracao: 30, intervalo: 10 };

// Validação por papel
igual("paciente não grava grade", normalizarPreferencias({ agendaGrade: grade, tema: "escuro" }, "PACIENTE"), { tema: "escuro" });
igual("médico grava grade", normalizarPreferencias({ agendaGrade: grade }, "MEDICO"), { agendaGrade: grade });
igual("admin só densidadeAdmin", normalizarPreferencias({ densidade: "grande", densidadeAdmin: "compacta" }, "ADMIN"), { densidadeAdmin: "compacta" });
igual("valor inválido cai", normalizarPreferencias({ tema: "roxo", densidade: 3 }, "MEDICO"), {});
igual("grade inválida cai (intervalo < 10)", normalizarPreferencias({ agendaGrade: { ...grade, intervalo: 5 } }, "MEDICO"), {});
igual("grade com pausa", normalizarPreferencias({ agendaGrade: { ...grade, pausaInicio: "10:00", pausaFim: "10:30" } }, "MEDICO"), {
  agendaGrade: { ...grade, pausaInicio: "10:00", pausaFim: "10:30" },
});
igual("grade com pausa pela metade cai", normalizarPreferencias({ agendaGrade: { ...grade, pausaInicio: "10:00" } }, "MEDICO"), {});
igual("chave estranha some (motivoConsulta nunca entra)", normalizarPreferencias({ motivoConsulta: "x", telefone: "1" }, "ADMIN"), {});
igual("tourVisto só true", normalizarPreferencias({ tourVisto: false }, "PACIENTE"), {});
igual("não-objeto", normalizarPreferencias([1, 2], "PACIENTE"), {});
igual("chaves do médico", chavesDoPapel("MEDICO"), ["tema", "densidade", "tourVisto", "agendaGrade"]);

// 1ª abertura: sobe só o que a nuvem não tem
{
  const p = planejarSincronizacao({
    nuvem: { tema: "claro" },
    local: { tema: "escuro", agendaGrade: grade },
    migrado: false,
    pendentes: [],
  });
  igual("migra só a chave ausente na nuvem", p.migrar, { agendaGrade: grade });
  igual("nuvem vence na chave que já tem", p.aplicarLocal, { tema: "claro" });
  igual("sem pendentes", p.pendentes, {});
}
// Já migrado: aparelho não sobe nada por conta própria
{
  const p = planejarSincronizacao({ nuvem: {}, local: { tema: "escuro" }, migrado: true, pendentes: [] });
  igual("migrado não sobe de novo", p.migrar, {});
  igual("migrado sem nuvem não mexe no local", p.aplicarLocal, {});
}
// Edição feita sem rede sobe e vence
{
  const p = planejarSincronizacao({ nuvem: { densidade: "grande" }, local: { densidade: "compacta" }, migrado: true, pendentes: ["densidade"] });
  igual("pendente sobe", p.pendentes, { densidade: "compacta" });
  igual("pendente não é sobrescrito pela nuvem", p.aplicarLocal, {});
}
// Pendente igual à nuvem: nada a enviar
{
  const p = planejarSincronizacao({ nuvem: { tema: "escuro" }, local: { tema: "escuro" }, migrado: true, pendentes: ["tema"] });
  igual("pendente já igual", p.pendentes, {});
}
// Aparelho novo: tudo vem da nuvem
{
  const p = planejarSincronizacao({ nuvem: { tema: "escuro", agendaGrade: grade }, local: {}, migrado: false, pendentes: [] });
  igual("aparelho novo recebe", p.aplicarLocal, { tema: "escuro", agendaGrade: grade });
  igual("aparelho novo não migra nada", p.migrar, {});
}

console.log(`preferencias-conta-logica: ${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);
