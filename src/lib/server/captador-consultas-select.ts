import "server-only";

/** Select estritamente administrativo — NUNCA lê motivoConsulta, resumoMedico, evolução, documentos ou CPF cifrado/hash. */
export const SELECT_CONSULTA_CAPTADOR = {
  id: true,
  captadorId: true,
  dataInicio: true,
  status: true,
  pago: true,
  valor: true,
  especialidade: true,
  medico: {
    select: {
      id: true,
      nome: true,
      perfilMedico: { select: { crm: true, especialidade: true } },
    },
  },
  pacienteSemConta: { select: { nomeCompleto: true, cpfUltimos4: true } },
  vinculoCaptador: { select: { status: true, expiraEm: true } },
  acessoConsulta: {
    select: {
      expiraEm: true,
      revogadoEm: true,
      bloqueadoAte: true,
      tentativasFalhas: true,
      ultimoAcessoEm: true,
    },
  },
  comissoesCaptador: { select: { captadorId: true, valorCentavos: true, status: true } },
} as const;

