/**
 * Testes unitários de src/lib/clinica-modulo.ts (PR 2 B2B).
 * Rodar: bun src/lib/clinica-modulo.teste.ts
 */
import {
  calcularHorariosLivresDia,
  podeConfirmarPagamentoExterno,
  serializarConsultaAdminClinica,
  validarAgendamentoClinica,
  validarAtualizacaoMedicoClinica,
  validarCadastroMedicoClinica,
} from "./clinica-modulo";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}\n  obtido:   ${JSON.stringify(obtido)}\n  esperado: ${JSON.stringify(esperado)}`);
  }
}

// 1. Cadastro / vínculo de médico
igual(
  "criar médico válido",
  validarCadastroMedicoClinica({
    modo: "criar",
    nome: "Dr. Carlos Lima",
    email: "Carlos@Clinica.com.br",
    crm: "CRM/GO 12345",
    especialidade: "Cardiologia",
    valorCentavos: 22000,
  }),
  {
    ok: true,
    dados: {
      modo: "criar",
      nome: "Dr. Carlos Lima",
      email: "carlos@clinica.com.br",
      crm: "CRM/GO 12345",
      especialidade: "Cardiologia",
      valorCentavos: 22000,
    },
  },
);

igual(
  "vincular médico existente válido",
  validarCadastroMedicoClinica({
    modo: "vincular",
    email: "dra@med.com.br",
    valorCentavos: 18000,
  }),
  {
    ok: true,
    dados: {
      modo: "vincular",
      email: "dra@med.com.br",
      valorCentavos: 18000,
    },
  },
);

igual(
  "rejeita médico sem CRM",
  validarCadastroMedicoClinica({
    modo: "criar",
    nome: "Dr. Carlos",
    email: "c@c.com",
    crm: "",
    especialidade: "Clínica",
  }).ok,
  false,
);

igual(
  "rejeita valorCentavos negativo",
  validarCadastroMedicoClinica({
    modo: "vincular",
    email: "c@c.com",
    valorCentavos: -100,
  }).ok,
  false,
);

// 2. Atualização de agenda / preço
igual(
  "rejeita horário vedado 23:00 na grade",
  validarAtualizacaoMedicoClinica({ horariosDisponiveis: ["09:00", "23:00"] }).ok,
  false,
);
igual(
  "aceita atualização de preço e dias",
  validarAtualizacaoMedicoClinica({
    ativo: true,
    valorCentavos: 25000,
    diasAtendimento: [1, 2, 3, 4, 5],
    horariosDisponiveis: ["08:00", "09:00"],
  }).ok,
  true,
);

// 3. Agendamento eletivo (CPF válido: 52998224725)
const agOk = validarAgendamentoClinica(
  {
    medicoId: "med_1",
    data: "2026-12-22",
    horario: "09:30",
    pacienteNome: "Ana Paula Souza",
    pacienteCpf: "529.982.247-25",
    pacienteDataNascimento: "1990-05-10",
  },
  "2026-12-19",
);
igual("agendamento eletivo válido", agOk, {
  ok: true,
  dados: {
    medicoId: "med_1",
    data: "2026-12-22",
    horario: "09:30",
    pacienteNome: "Ana Paula Souza",
    pacienteCpfDigitos: "52998224725",
    pacienteCpfFormatado: "529.982.247-25",
    pacienteDataNascimento: "1990-05-10",
  },
});

igual(
  "agendamento rejeita CPF inválido",
  validarAgendamentoClinica(
    {
      medicoId: "med_1",
      data: "2026-12-22",
      horario: "09:30",
      pacienteNome: "Ana Paula",
      pacienteCpf: "111.111.111-11",
      pacienteDataNascimento: "1990-05-10",
    },
    "2026-12-19",
  ).ok,
  false,
);

igual(
  "agendamento rejeita DN futura",
  validarAgendamentoClinica(
    {
      medicoId: "med_1",
      data: "2026-12-22",
      horario: "09:30",
      pacienteNome: "Ana Paula",
      pacienteCpf: "52998224725",
      pacienteDataNascimento: "2027-01-01",
    },
    "2026-12-19",
  ).ok,
  false,
);

igual(
  "agendamento rejeita horário 23:30",
  validarAgendamentoClinica(
    {
      medicoId: "med_1",
      data: "2026-12-22",
      horario: "23:30",
      pacienteNome: "Ana Paula",
      pacienteCpf: "52998224725",
      pacienteDataNascimento: "1990-05-10",
    },
    "2026-12-19",
  ).ok,
  false,
);

// 4. Cálculo de horários livres (2026-12-22 é terça-feira = diaSemana 2)
igual(
  "horários livres respeitam ocupados, pausas e ordem",
  calcularHorariosLivresDia({
    dataIso: "2026-12-22",
    grade: { padrao: ["14:00", "08:00", "08:30", "12:00", "12:30", "23:00"], dias: {} },
    diasAtendimento: [1, 2, 3, 4, 5],
    pausasSemanais: [{ dia: 2, inicio: "12:00", fim: "13:00" }],
    bloqueado: false,
    ocupadosHhmm: ["08:30"],
    hojeIso: "2026-12-19",
  }),
  ["08:00", "14:00"],
);

igual(
  "horários livres vazio quando dia bloqueado",
  calcularHorariosLivresDia({
    dataIso: "2026-12-22",
    grade: { padrao: ["08:00", "09:00"], dias: {} },
    diasAtendimento: [],
    pausasSemanais: [],
    bloqueado: true,
    ocupadosHhmm: [],
    hojeIso: "2026-12-19",
  }),
  [],
);

igual(
  "horários livres vazio fora dos dias de atendimento",
  calcularHorariosLivresDia({
    dataIso: "2026-12-20", // domingo = 0
    grade: { padrao: ["08:00", "09:00"], dias: {} },
    diasAtendimento: [1, 2, 3, 4, 5],
    pausasSemanais: [],
    bloqueado: false,
    ocupadosHhmm: [],
    hojeIso: "2026-12-19",
  }),
  [],
);

igual(
  "horários livres hoje filtra horários passados",
  calcularHorariosLivresDia({
    dataIso: "2026-12-19",
    grade: { padrao: ["08:00", "10:00", "18:00"], dias: {} },
    diasAtendimento: [],
    pausasSemanais: [],
    bloqueado: false,
    ocupadosHhmm: [],
    hojeIso: "2026-12-19",
    horaAtualHhmm: "10:00",
  }),
  ["18:00"],
);

// 5. Regra de confirmação de pagamento externo
igual(
  "permite confirmar pagamento externo pendente",
  podeConfirmarPagamentoExterno({ cobranca: "externa", status: "em_espera", pago: false }),
  { ok: true },
);
igual(
  "bloqueia confirmação manual em consulta stripe",
  podeConfirmarPagamentoExterno({ cobranca: "stripe", status: "em_espera", pago: false }).ok,
  false,
);
igual(
  "bloqueia confirmação em consulta cancelada",
  podeConfirmarPagamentoExterno({ cobranca: "externa", status: "cancelada", pago: false }).ok,
  false,
);
igual(
  "bloqueia confirmação duplicada quando já paga",
  podeConfirmarPagamentoExterno({ cobranca: "externa", status: "confirmada", pago: true }).ok,
  false,
);

// 6. Serialização estritamente administrativa (sem vazamento clínico)
const brutoComClinico = {
  id: "cons_1",
  data: "2026-12-22",
  horario: "09:30",
  dataInicio: new Date("2026-12-22T12:30:00.000Z"),
  status: "em_espera",
  cobranca: "externa",
  pago: false,
  pagamentoConfirmadoEm: null,
  valorReais: 180,
  medico: { id: "med_1", nome: "Dr. João", crm: "CRM/GO 1", especialidade: "Clínica" },
  paciente: { id: "pac_1", nome: "Maria", cpfMascarado: "•••.982.•••-25", dataNascimento: "1990-05-10" },
  // Campos clínicos extras não podem aparecer no DTO
  motivoConsulta: "Dor torácica",
  resumoMedico: "Conduta sigilosa",
  evolucao: { texto: "Prontuário" },
  documentos: [{ tipo: "receita" }],
};
const dto = serializarConsultaAdminClinica(brutoComClinico) as Record<string, unknown>;
igual("DTO não vaza motivoConsulta", "motivoConsulta" in dto, false);
igual("DTO não vaza resumoMedico", "resumoMedico" in dto, false);
igual("DTO não vaza evolucao", "evolucao" in dto, false);
igual("DTO não vaza documentos", "documentos" in dto, false);
igual("DTO calcula valorCentavos", dto.valorCentavos, 18000);

console.log(`clinica-modulo: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
