/**
 * Testes do Centro de Comando / Fila (funções puras) e do rótulo do atalho.
 * Rodar: bun src/components/bion/admin/metricas.teste.ts  (também com TZ=UTC e TZ=Asia/Tokyo)
 */
import type { AuditLog, Consulta, Medico, TicketSuporte } from "@/lib/bion-tipos";
import { centavosDoValor, contarPorCategoria, especialidades30d, montarFila, resumoHoje, resumoMedicos, serieDiaria, type RepasseWire, type ReembolsoWire, type SemDesfechoWire, type NaoAtendidaWire, type EsperaMedicoWire, type EvolucaoPendenteWire } from "./metricas";
import { ehApple, rotuloAtalhoBusca } from "./ui/atalho";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  // Intl usa espaço não separável em "R$ 1,00": normaliza para comparar.
  const a = JSON.stringify(obtido).replace(/\u00a0/g, " ");
  const b = JSON.stringify(esperado);
  if (a === b) ok++;
  else {
    falhas++;
    console.error(`✗ ${nome}\n   obtido:   ${a}\n   esperado: ${b}`);
  }
}
const t = (iso: string) => Date.parse(iso);
const AGORA = t("2026-10-04T10:00:00-03:00");

let n = 0;
function consulta(iso: string, status: Consulta["status"], extra: Partial<Consulta> = {}): Consulta {
  n++;
  return { id: `c${n}`, medico: "Dra. A", especialidade: "Clínica Geral", paciente: `P${n}`, data: "", hora: "", status, ts: t(iso), ...extra };
}

/* ---------- valor → centavos ---------- */
igual("valor inteiro", centavosDoValor("R$ 150"), 15000);
igual("valor com 1 casa", centavosDoValor("R$ 150,5"), 15050);
igual("valor com 2 casas", centavosDoValor("R$ 99,90"), 9990);
igual("valor com milhar", centavosDoValor("R$ 1.234,56"), 123456);
igual("valor vazio", centavosDoValor(undefined), 0);
igual("valor lixo", centavosDoValor("grátis"), 0);

/* ---------- hoje no fuso de SP ---------- */
const lista: Consulta[] = [
  consulta("2026-10-04T00:00:00-03:00", "concluida", { pago: true, valor: "R$ 100" }), // 1º minuto do dia (SP)
  consulta("2026-10-04T09:45:00-03:00", "confirmada", { pago: true, valor: "R$ 150,50" }), // agora - 15 min
  consulta("2026-10-04T10:20:00-03:00", "pendente_anamnese"), // agora + 20 min
  consulta("2026-10-04T11:00:00-03:00", "em_espera"),
  consulta("2026-10-04T15:00:00-03:00", "cancelada", { pago: true, valor: "R$ 999" }),
  consulta("2026-10-04T16:00:00-03:00", "aguardando_reagendamento"),
  consulta("2026-10-04T23:30:00-03:00", "confirmada"), // 02:30 UTC do dia 05: ainda é HOJE em SP
  consulta("2026-10-05T00:30:00-03:00", "confirmada"), // amanhã em SP
  consulta("2026-10-03T23:59:00-03:00", "concluida"), // ontem em SP (02:59 UTC do dia 04)
];
const r = resumoHoje(lista, AGORA);
igual("total do dia (SP)", r.total, 7);
igual("a realizar", r.agendadas, 4);
igual("concluídas", r.concluidas, 1);
igual("canceladas", r.canceladas, 1);
igual("aguardando reagendamento", r.reagendar, 1);
igual("em andamento: janela de 30 min + quem está na sala", r.aoVivo.map((c) => c.id), ["c2", "c3", "c4"]);
igual("próximas em ordem", r.proximas.map((c) => c.id), ["c2", "c3", "c4", "c7"]);
igual("pagas (sem canceladas)", r.pagas, 2);
igual("bruto pago em centavos", r.brutoPagoCentavos, 25050);
const rg = resumoHoje([...lista, consulta("2026-10-04T12:00:00-03:00", "confirmada", { pago: true, valor: "R$ 0" })], AGORA);
igual("retorno grátis (valor 0) não conta como paga", rg.pagas, 2);
igual("retorno grátis não soma no bruto", rg.brutoPagoCentavos, 25050);
igual("retorno grátis entra no total do dia", rg.total, 8);

const s = serieDiaria(lista, AGORA, 3);
igual("série: rótulos", s.map((x) => x.rotulo), ["sex, 02/10", "Ontem", "Hoje"]);
igual("série: totais sem canceladas", s.map((x) => x.total), [0, 1, 6]);

const esp = especialidades30d(
  [
    consulta("2026-10-01T10:00:00-03:00", "concluida", { especialidade: "Dermatologia" }),
    consulta("2026-10-02T10:00:00-03:00", "concluida", { especialidade: "Dermatologia" }),
    consulta("2026-10-03T10:00:00-03:00", "concluida", { especialidade: "Cardiologia" }),
    consulta("2026-10-03T10:00:00-03:00", "cancelada", { especialidade: "Cardiologia" }),
    consulta("2026-09-01T10:00:00-03:00", "concluida", { especialidade: "Pediatria" }), // > 30 dias
    consulta("2026-10-10T10:00:00-03:00", "confirmada", { especialidade: "Psicologia" }), // futuro
    consulta("2026-10-04T08:00:00-03:00", "concluida", { especialidade: "" }),
  ],
  AGORA,
);
igual("especialidades 30 dias", esp, [
  { nome: "Dermatologia", total: 2, pct: 50 },
  { nome: "Cardiologia", total: 1, pct: 25 },
  { nome: "Sem especialidade", total: 1, pct: 25 },
]);
igual("especialidades vazio", especialidades30d([], AGORA), []);

/* ---------- médicos ---------- */
const med = (id: string, status: Medico["status"]): Medico => ({
  id, nome: `Dr. ${id}`, crm: `${id}-SP`, especialidade: "Clínica", subespecialidades: [], valor: 0, avaliacao: 0, numAvaliacoes: 0,
  formacao: "", experiencia: "", idiomas: [], bio: "", status, horariosDisponiveis: [],
  diasAtendimento: [], pausasSemanais: [],
});
const medicos = [med("1", "ativo"), med("2", "pendente"), med("3", "suspenso"), med("4", "ativo")];
igual("resumo médicos", resumoMedicos(medicos), { ativos: 2, validacao: 1, suspensos: 1 });

/* ---------- fila ---------- */
const tickets: TicketSuporte[] = [
  { id: "t1", usuario: "Ana", perfil: "paciente", assunto: "Sala não abre", categoria: "tecnico", mensagem: "", data: "04/10", status: "aberto" },
  { id: "t2", usuario: "Bia", perfil: "medico", assunto: "Resolvido", categoria: "outro", mensagem: "", data: "03/10", status: "resolvido" },
];
const logs: AuditLog[] = [
  { id: "a1", ts: AGORA - 3_600_000, acao: "LOGIN_FALHOU_REPETIDO", categoria: "autenticacao", severidade: "critical", usuario: "x", role: "admin" },
  { id: "a2", ts: AGORA - 2 * 86_400_000, acao: "ANTIGO", categoria: "sistema", severidade: "critical", usuario: "x", role: "admin" },
  { id: "a3", ts: AGORA - 60_000, acao: "INFO", categoria: "sistema", severidade: "info", usuario: "x", role: "admin" },
];
const repasses: RepasseWire[] = [
  { id: "r1", medicoId: "m1", medico: "Dra. Ok", competencia: "2026-10-03", status: "fechado", liquidoCentavos: 91050, itens: 3, fechadoEm: "2026-10-04T02:30:00.000Z" },
  { id: "r2", medicoId: "m2", medico: "Dr. Segundo", competencia: "2026-10-03", status: "fechado", liquidoCentavos: 5000, itens: 1, fechadoEm: "2026-10-04T02:30:00.000Z" },
  { id: "r3", medicoId: "m3", medico: "Dr. Antigo", competencia: "2026-10-02", status: "fechado", liquidoCentavos: 1000, itens: 1, fechadoEm: "2026-10-03T02:30:00.000Z" },
  { id: "r4", medicoId: "m4", medico: "Dr. Pago", competencia: "2026-10-01", status: "pago", liquidoCentavos: 1000, itens: 1, fechadoEm: null },
];
const reembolsos: ReembolsoWire[] = [
  { id: "e1", status: "em_analise", valorCentavos: 15000, criadoEm: "2026-10-04T11:00:00.000Z", consulta: { id: "c", especialidade: "Clínica", dataInicio: "2026-10-03T13:00:00.000Z", medico: "Dra. A", paciente: "Paulo" } },
  { id: "e2", status: "negado", valorCentavos: 15000, criadoEm: "2026-10-01T11:00:00.000Z", consulta: null },
];
const fila = montarFila({ medicos, tickets, auditLogs: logs, repasses, reembolsos }, AGORA);
igual(
  "fila: ordem por urgência e idade",
  fila.map((i) => i.chave),
  ["audit-a1", "reembolso-e1", "medico-2", "chamado-t1", "repasse-r3", "repasse-r2", "repasse-r1"],
);
igual("fila: contagem", contarPorCategoria(fila), { validacao: 1, espera_medico: 0, evolucao_pendente: 0, nao_atendida: 0, desfecho: 0, renovacao: 0, reembolso: 1, repasse: 3, chamado: 1, sistema: 1 });
const rr = fila.find((i) => i.chave === "repasse-r2")!;
igual("fila: repasse sem avisos de PIX", [rr.tom, rr.chips.map((c) => c.rotulo), rr.destino], ["dinheiro", ["A pagar"], "admin-repasses?repasse=r2"]);
igual("fila: repasse detalhe", rr.detalhe, "03/10 · R$ 50,00 · 1 consulta");
igual("fila: nenhum chip de PIX/chave", fila.flatMap((i) => i.chips.map((c) => c.rotulo)).filter((r) => /pix|chave|cnpj/i.test(r)), []);
const re = fila.find((i) => i.chave === "reembolso-e1")!;
igual("fila: reembolso", [re.titulo, re.detalhe, re.destino], ["Reembolso · Paulo", "Dra. A · consulta ontem 10:00 · R$ 150,00", "admin-agendamentos?aba=reembolsos"]);
igual("fila: médico em validação", [fila[2].titulo, fila[2].detalhe, fila[2].destino], ["Dr. 2", "Clínica · CRM 2-SP", "admin-medicos?aba=validacao&medico=2"]);
igual("fila: médico, reembolso e chamado têm ref; repasse não", [
  fila.find((i) => i.chave === "medico-2")?.ref,
  re.ref,
  fila.find((i) => i.chave === "chamado-t1")?.ref,
  rr.ref ?? null,
], [{ tipo: "medico", id: "2" }, { tipo: "reembolso", id: "e1" }, { tipo: "chamado", id: "t1" }, null]);
igual("fila: auditoria crítica humanizada", fila[0].titulo, "Login falhou repetido");
igual("fila: chamado abre a conversa", fila.find((i) => i.chave === "chamado-t1")!.destino, "suporte?chamado=t1");
igual("humanizar mantém siglas", montarFila({ medicos: [], tickets: [], repasses: null, reembolsos: null, auditLogs: [{ ...logs[0], acao: "LGPD_COFRE_CONSULTADO" }] }, AGORA)[0].titulo, "LGPD cofre consultado");
igual("fila: sem rotas ainda (null) não quebra", montarFila({ medicos: [], tickets: [], auditLogs: [], repasses: null, reembolsos: null }, AGORA), []);
igual(
  "fila: decisão já tomada (médico aprovado) não vira pendência",
  montarFila(
    {
      medicos: [],
      tickets: [],
      repasses: null,
      reembolsos: null,
      auditLogs: [{ id: "a4", ts: AGORA - 60_000, acao: "MEDICO_APROVADO", categoria: "admin", severidade: "critical", usuario: "Admin", role: "admin" }],
    },
    AGORA,
  ),
  [],
);
igual(
  "fila: falha crítica continua entrando",
  montarFila(
    {
      medicos: [],
      tickets: [],
      repasses: null,
      reembolsos: null,
      auditLogs: [{ id: "a5", ts: AGORA - 60_000, acao: "STRIPE_VALOR_DIVERGENTE", categoria: "pagamento", severidade: "critical", usuario: "x", role: "admin" }],
    },
    AGORA,
  ).map((i) => i.chave),
  ["audit-a5"],
);

/* ---------- fila: sem desfecho há mais de 24 h ---------- */
const semDesfecho: SemDesfechoWire[] = [
  { id: "s1", medicoId: "m1", medico: "Dra. Ana", paciente: "Rita", especialidade: "Clínica", dataInicio: "2026-10-02T13:00:00.000Z", status: "confirmada", pago: true, valor: 150 },
  { id: "s2", medicoId: "m1", medico: "Dra. Ana", paciente: "Caio", especialidade: "Pediatria", dataInicio: "2026-10-03T12:00:00.000Z", status: "em_espera", pago: false, valor: 100 },
  // 23 h atrás: ainda não entra (o médico tinha até 23:30 do dia; o servidor já filtra, a tela confere)
  { id: "s3", medicoId: "m1", medico: "Dra. Ana", paciente: "Lia", especialidade: "Clínica", dataInicio: "2026-10-03T14:00:00.000Z", status: "confirmada", pago: true, valor: 150 },
];
const filaD = montarFila({ medicos: [], tickets: [], auditLogs: [], repasses: null, reembolsos: null, semDesfecho }, AGORA);
igual("fila sem desfecho: só as de mais de 24 h, mais antiga primeiro", filaD.map((i) => i.chave), ["desfecho-s1", "desfecho-s2"]);
igual("fila sem desfecho: título, detalhe e destino (abre o Corrigir desfecho)", [filaD[0].titulo, filaD[0].detalhe, filaD[0].destino, filaD[0].categoria], [
  "Sem desfecho · Rita",
  "Dra. Ana · Clínica · sex, 02/10 10:00",
  "admin-agendamentos?consulta=s1&acao=desfecho",
  "desfecho",
]);
igual("fila sem desfecho: chips (pago fica fora do repasse)", [filaD[0].chips.map((c) => c.rotulo), filaD[1].chips.map((c) => c.rotulo)], [
  ["Sem desfecho", "Pago · fora do repasse"],
  ["Sem desfecho", "Não pago"],
]);
igual("fila sem desfecho: contagem", contarPorCategoria(filaD).desfecho, 2);
igual("fila sem desfecho: ref para corrigir no card", filaD[0].ref, { tipo: "desfecho", id: "s1" });

/* ---------- fila: chamada não atendida (toque) ---------- */
const naoAtendidas: NaoAtendidaWire[] = [
  {
    consultaId: "n1", dataInicio: "2026-10-03T18:00:00.000Z", medico: "Dra. Ana", paciente: "Rita", especialidade: "Clínica",
    quem: [{ papel: "paciente", nome: "Rita", motivo: "expirada", em: "2026-10-03T18:12:00.000Z" }],
  },
  {
    consultaId: "n2", dataInicio: "2026-10-03T17:00:00.000Z", medico: "Dr. Beto", paciente: "Caio", especialidade: "Pediatria",
    quem: [
      { papel: "paciente", nome: "Caio", motivo: "recusada", em: "2026-10-03T17:01:00.000Z" },
      { papel: "medico", nome: "Dr. Beto", motivo: "expirada", em: "2026-10-03T17:12:00.000Z" },
    ],
  },
  { consultaId: "n3", dataInicio: "2026-10-03T16:00:00.000Z", medico: "Dr. Beto", paciente: "Lia", especialidade: "Clínica", quem: [] },
];
const filaN = montarFila({ medicos: [], tickets: [], auditLogs: [], repasses: null, reembolsos: null, naoAtendidas }, AGORA);
igual("fila não atendida: sem 'quem' não entra; mais antiga primeiro", filaN.map((i) => i.chave), ["nao-atendida-n2", "nao-atendida-n1"]);
igual("fila não atendida: título, detalhe com quem e a hora, destino (detalhe, não a sala)", [filaN[1].titulo, filaN[1].detalhe, filaN[1].destino, filaN[1].categoria], [
  "Chamada não atendida · Rita",
  "Dra. Ana · Clínica · Ontem 15:00 · paciente não atendeu às 15:12",
  "admin-agendamentos?consulta=n1",
  "nao_atendida",
]);
igual("fila não atendida: chips por participante", filaN[0].chips.map((c) => c.rotulo), ["Paciente recusou", "Médico não atendeu"]);
igual("fila não atendida: contagem", contarPorCategoria(filaN).nao_atendida, 2);

/* ---------- evolução pendente com paciente esperando ---------- */
const ep: EvolucaoPendenteWire[] = [
  { consultaId: "e1", dataInicio: "2026-10-04T09:50:00-03:00", medico: "Dra. A", paciente: "Bia", especialidade: "Clínica Geral", esperandoDesde: "2026-10-04T09:52:00-03:00",
    pendentes: [{ consultaId: "e0", paciente: "Caio", status: "rascunho", dataInicio: "2026-10-04T09:00:00-03:00" }] },
  { consultaId: "e2", dataInicio: "2026-10-04T09:50:00-03:00", medico: "Dr. B", paciente: "Duda", especialidade: "", esperandoDesde: null, pendentes: [] },
];
const filaEv = montarFila({ medicos: [], tickets: [], auditLogs: [], repasses: [], reembolsos: [], evolucaoPendente: ep }, AGORA);
igual("fila evolução: só com pendência", filaEv.map((i) => i.chave), ["evolucao-pendente-e1"]);
igual("fila evolução: categoria/tom", [filaEv[0].categoria, filaEv[0].tom], ["evolucao_pendente", "critico"]);
igual("fila evolução: detalhe", filaEv[0].detalhe, "Dra. A · Clínica Geral · Hoje 09:50 · na sala desde 09:52 · evolução de Caio (Hoje 09:00) em rascunho");
igual("fila evolução: destino", filaEv[0].destino, "admin-agendamentos?consulta=e1");
igual("fila evolução: contagem", contarPorCategoria(filaEv).evolucao_pendente, 1);

/* ---------- atalho da busca ---------- */
igual("Mac", ehApple("MacIntel"), true);
igual("macOS (userAgentData)", ehApple("macOS"), true);
igual("iPhone", ehApple("iPhone"), true);
igual("Windows", ehApple("Win32"), false);
igual("Linux", ehApple("Linux x86_64"), false);
igual("Android", ehApple("Linux armv8l", "Mozilla/5.0 (Linux; Android 14)"), false);
igual("sem plataforma, UA de Mac", ehApple("", "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)"), true);
igual("rótulo Mac", rotuloAtalhoBusca(true).curto, "⌘K");
igual("rótulo outros", rotuloAtalhoBusca(false).curto, "Ctrl K");

// Paciente esperando médico: aguardando (atenção) e expirada sem escolha (crítico).
const esperas: EsperaMedicoWire[] = [
  { consultaId: "e1", status: "aguardando", iniciadaEm: "2026-10-04T12:55:00.000Z", expiraEm: "2026-10-04T13:05:00.000Z", dataInicio: "2026-10-04T12:55:00.000Z", medico: "Dra. A", paciente: "P1", especialidade: "Clínica" },
  { consultaId: "e2", status: "expirada", iniciadaEm: "2026-10-04T12:30:00.000Z", expiraEm: "2026-10-04T12:40:00.000Z", dataInicio: "2026-10-04T12:30:00.000Z", medico: "Dr. B", paciente: "P2", especialidade: "Clínica" },
];
const filaE = montarFila({ medicos: [], tickets: [], auditLogs: [], repasses: null, reembolsos: null, esperas }, AGORA);
igual("espera: dois itens na categoria", filaE.filter((i) => i.categoria === "espera_medico").map((i) => [i.chave, i.tom]), [["espera-e2", "critico"], ["espera-e1", "atencao"]]);
igual("espera: contagem", contarPorCategoria(filaE).espera_medico, 2);
igual("espera: destino", filaE.find((i) => i.chave === "espera-e2")?.destino, "admin-agendamentos?consulta=e2");

/* ---------- fila: renovações pendentes há mais de 24 h (só contagem) ---------- */
const filaR = montarFila({ medicos: [], tickets: [], auditLogs: [], repasses: null, reembolsos: null, renovacoes: { total: 3, horas: 24, ids: ["r1", "r2", "r3"], maisAntigoEm: "2026-10-01T10:00:00.000Z" } }, AGORA);
igual("fila renovações: um item com a contagem", [filaR.length, filaR[0].titulo, filaR[0].categoria, contarPorCategoria(filaR).renovacao], [1, "3 renovações pendentes há mais de 24 h", "renovacao", 1]);
igual("fila renovações: zero não aparece", montarFila({ medicos: [], tickets: [], auditLogs: [], repasses: null, reembolsos: null, renovacoes: { total: 0, horas: 24, ids: [], maisAntigoEm: null } }, AGORA), []);

console.log(`${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);
