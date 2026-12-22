import "server-only";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import type { UsuarioSessao } from "@/lib/server/auth";
import { lerSessaoPortal } from "@/lib/server/acesso-paciente-portal";

/**
 * Painel completo do paciente (/paciente) para quem entrou com CPF + data de
 * nascimento em /entrar.
 *
 * O portal (/api/paciente-cpf/entrar) continua sendo a ÚNICA porta: Turnstile
 * fail-closed, trava de erros, resposta neutra e cookie httpOnly
 * "bion_paciente_portal". Aqui essa sessão só é LIDA e traduzida para uma
 * sessão de paciente do app, sempre com role PACIENTE:
 *
 *  - conta do app (User PACIENTE ativo) cujo CPF e nascimento bateram → a
 *    própria conta, como no login com e-mail;
 *  - paciente só em PacienteSemConta (agendado por captador) → o usuário
 *    técnico sem login das consultas dele (Consulta.pacienteId), o mesmo
 *    participante que o link /c e o portal já usam na sala;
 *  - os dois ao mesmo tempo → a conta do app, e as consultas do cadastro sem
 *    conta entram pelo pacienteSemContaId (nunca pelo usuário técnico).
 *
 * A sessão por CPF nunca vira MEDICO, CAPTADOR, ADMIN ou CLINICA: os guards
 * exigirPapel continuam decidindo pelo role, que aqui é sempre PACIENTE.
 */

export const DOMINIO_SEM_LOGIN = "@sem-login.bion.internal";

export type AcessoCpf = {
  /** Cadastro sem conta (captador) desta pessoa, se o nascimento bateu nele. */
  semContaId: string | null;
  /** Conta do app desta pessoa, se o nascimento bateu nela. */
  contaId: string | null;
};

export type UsuarioSessaoCpf = UsuarioSessao & { acessoCpf: AcessoCpf };

export function ehSessaoCpf(u: UsuarioSessao | null | undefined): u is UsuarioSessaoCpf {
  return !!u && !!(u as Partial<UsuarioSessaoCpf>).acessoCpf;
}

/** Usuário técnico sem login criado pelo captador/clínica (nunca entra com senha). */
export function ehUsuarioSemLogin(u: { email: string; senhaHash?: string | null }): boolean {
  return u.email.endsWith(DOMINIO_SEM_LOGIN) || (u.senhaHash ?? "").startsWith("sem-login:");
}

type UsuarioTecnico = { id: string; nome: string };

/**
 * Usuário técnico do cadastro sem conta: o das consultas dele. Sem consulta
 * ainda (raro), reaproveita um técnico livre já criado para este cadastro ou
 * cria um novo — sempre com o marcador do cadastro, para o próximo acesso achar.
 */
async function usuarioTecnicoDoSemConta(semContaId: string, nome: string): Promise<UsuarioTecnico | null> {
  const consulta = await db.consulta.findFirst({
    where: { pacienteSemContaId: semContaId },
    orderBy: { createdAt: "desc" },
    select: { paciente: { select: { id: true, nome: true, role: true, status: true } } },
  });
  const p = consulta?.paciente;
  if (p) return p.role === "PACIENTE" && p.status === "ativo" ? { id: p.id, nome: p.nome } : null;

  const marcador = `sem-conta:${semContaId}`;
  const livre = await db.user.findFirst({
    where: { email: { endsWith: DOMINIO_SEM_LOGIN }, senhaHash: marcador, role: "PACIENTE", status: "ativo" },
    select: { id: true, nome: true },
  });
  if (livre) return livre;
  return db.user.create({
    data: {
      nome,
      email: `pac.${crypto.randomUUID()}${DOMINIO_SEM_LOGIN}`,
      senhaHash: marcador,
      role: "PACIENTE",
      status: "ativo",
      precisaTrocarSenha: false,
    },
    select: { id: true, nome: true },
  });
}

/** Sessão do app equivalente ao cookie do portal por CPF, ou null. */
export async function sessaoPacientePorCpf(): Promise<UsuarioSessaoCpf | null> {
  let portal: Awaited<ReturnType<typeof lerSessaoPortal>>;
  try {
    portal = await lerSessaoPortal();
  } catch {
    return null;
  }
  if (!portal) return null;
  const { semContaId, contaId } = portal.dono;
  const acessoCpf: AcessoCpf = { semContaId, contaId };

  if (contaId) {
    const u = await db.user.findUnique({
      where: { id: contaId },
      select: { id: true, nome: true, email: true, role: true, status: true, supabaseId: true },
    });
    // lerSessaoPortal já conferiu role/status/CPF; confere de novo por segurança.
    if (!u || u.role !== "PACIENTE" || u.status !== "ativo") return null;
    return {
      id: u.id,
      nome: u.nome,
      email: u.email,
      role: "PACIENTE",
      precisaTrocarSenha: false,
      supabaseId: u.supabaseId,
      acessoCpf,
    };
  }

  if (!semContaId) return null;
  const tecnico = await usuarioTecnicoDoSemConta(semContaId, portal.nome);
  if (!tecnico) return null;
  return {
    id: tecnico.id,
    nome: portal.nome || tecnico.nome,
    // E-mail técnico nunca aparece para o paciente.
    email: "",
    role: "PACIENTE",
    precisaTrocarSenha: false,
    supabaseId: null,
    acessoCpf,
  };
}

/* ------------------------------ dono ------------------------------ */

type ConsultaDono = { pacienteId: string; pacienteSemContaId?: string | null };

/**
 * A consulta é deste paciente? Sessão normal: só Consulta.pacienteId.
 * Sessão por CPF: também as consultas do cadastro sem conta dela.
 */
export function consultaDoPaciente(usuario: UsuarioSessao, c: ConsultaDono): boolean {
  if (c.pacienteId === usuario.id) return true;
  if (!ehSessaoCpf(usuario) || usuario.role !== "PACIENTE") return false;
  const sc = usuario.acessoCpf.semContaId;
  return !!sc && c.pacienteSemContaId === sc;
}

/**
 * Id do paciente a usar nas regras que comparam com Consulta.pacienteId
 * (elegibilidade do checkout, sala). Sessão normal: o próprio id. Sessão por
 * CPF dona da consulta pelo cadastro sem conta: o pacienteId da consulta.
 */
export function idPacienteNaConsulta(usuario: UsuarioSessao, c: ConsultaDono): string {
  if (c.pacienteId !== usuario.id && consultaDoPaciente(usuario, c)) return c.pacienteId;
  return usuario.id;
}

/** Filtro de consultas do paciente (bootstrap). */
export function whereConsultasDoPaciente(usuario: UsuarioSessao) {
  const sc = ehSessaoCpf(usuario) ? usuario.acessoCpf.semContaId : null;
  return sc ? { OR: [{ pacienteId: usuario.id }, { pacienteSemContaId: sc }] } : { pacienteId: usuario.id };
}

/** Filtro de documentos/avaliações ligados a consulta do cadastro sem conta. */
export function whereDocumentosDoPaciente(usuario: UsuarioSessao) {
  const sc = ehSessaoCpf(usuario) ? usuario.acessoCpf.semContaId : null;
  return sc
    ? { OR: [{ pacienteId: usuario.id }, { consulta: { is: { pacienteSemContaId: sc } } }] }
    : { pacienteId: usuario.id };
}

/**
 * Para rotas que agem sobre UMA consulta (sala, ICE, espera, reembolso): a
 * sessão por CPF dona da consulta pelo cadastro sem conta age como o
 * pacienteId daquela consulta (usuário técnico), igual ao link /c e ao portal.
 * Sessão normal, ou consulta que não é dela: devolve a própria sessão.
 */
export async function usuarioDoPacienteNaConsulta<U extends UsuarioSessao>(usuario: U, consultaId: string): Promise<U> {
  if (!ehSessaoCpf(usuario) || !usuario.acessoCpf.semContaId || !consultaId) return usuario;
  const c = await db.consulta.findUnique({
    where: { id: consultaId },
    select: { pacienteId: true, pacienteSemContaId: true },
  });
  if (!c) return usuario;
  return { ...usuario, id: idPacienteNaConsulta(usuario, c) };
}

/**
 * where de "consulta <id> deste paciente" para findFirst. Sessão normal: igual
 * a { id, pacienteId: usuario.id }. Sessão por CPF: também pelo cadastro sem conta.
 */
export function whereConsultaDoPaciente(usuario: UsuarioSessao, id: string) {
  const dono = whereConsultasDoPaciente(usuario);
  return "OR" in dono ? { id, OR: dono.OR } : { id, pacienteId: usuario.id };
}

/**
 * Campos de captador para uma consulta NOVA marcada pelo próprio paciente.
 * Só na sessão por CPF de quem tem cadastro sem conta: liga a consulta ao
 * PacienteSemConta e, se houver vínculo vigente (ativo não vencido) ou reserva
 * da carteira de 12 meses desse CPF, ao captador e ao vínculo. Não cria nem
 * muda vínculo. Sessão normal: nada (objeto vazio).
 */
export async function vinculoCaptadorParaNovaConsulta(
  tx: Pick<typeof db, "pacienteSemConta" | "vinculoCaptadorPaciente">,
  usuario: UsuarioSessao,
  agora: Date = new Date(),
): Promise<{ pacienteSemContaId?: string; captadorId?: string; vinculoCaptadorId?: string }> {
  if (!ehSessaoCpf(usuario) || usuario.role !== "PACIENTE" || !usuario.acessoCpf.semContaId) return {};
  const semContaId = usuario.acessoCpf.semContaId;
  const p = await tx.pacienteSemConta.findUnique({ where: { id: semContaId }, select: { cpfHash: true } });
  if (!p) return {};
  const vinculos = await tx.vinculoCaptadorPaciente.findMany({
    where: { cpfHash: p.cpfHash, status: { in: ["ativo", "reservado"] } },
    select: { id: true, captadorId: true, status: true, expiraEm: true, reservadoEm: true },
  });
  const ativo = vinculos.find((v) => v.status === "ativo" && (!v.expiraEm || v.expiraEm.getTime() > agora.getTime()));
  const reserva = vinculos
    .filter((v) => v.status === "reservado")
    .sort((a, b) => b.reservadoEm.getTime() - a.reservadoEm.getTime())[0];
  const v = ativo ?? reserva;
  return {
    pacienteSemContaId: semContaId,
    ...(v ? { captadorId: v.captadorId, vinculoCaptadorId: v.id } : {}),
  };
}

/** Cadastro sem conta da sessão por CPF (para conferir choque de horário), ou null. */
export function pacienteSemContaDaSessao(usuario: UsuarioSessao): string | null {
  return ehSessaoCpf(usuario) && usuario.role === "PACIENTE" ? usuario.acessoCpf.semContaId : null;
}
