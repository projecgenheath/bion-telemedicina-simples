import type { Consulta, Sessao } from "@/lib/bion-tipos";

/**
 * G-15: a consulta pertence ao paciente logado?
 *
 * O bootstrap do store já recorta as consultas por `pacienteId`, então o
 * filtro por nome não vazava dado de outro paciente — o efeito era o
 * contrário: a consulta, o pagamento e o contato do médico DESAPARECIAM da
 * tela quando a grafia do nome no snapshot diferia do nome da sessão (ex.:
 * "Ana Maria" x "Ana Maria Souza"). O nome fica só como fallback legado para
 * consulta que ainda não tem `pacienteId`.
 */
type ConsultaDoPaciente = Pick<Consulta, "paciente"> & { pacienteId?: string | null };
type SessaoDoPaciente = Pick<Sessao, "nome"> & { id?: string | null };

export function consultaDoPaciente(c: ConsultaDoPaciente, sessao: SessaoDoPaciente): boolean {
  if (sessao.id) return c.pacienteId ? c.pacienteId === sessao.id : c.paciente === sessao.nome;
  return c.paciente === sessao.nome;
}