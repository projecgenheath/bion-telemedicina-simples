import "server-only";
import type { Prisma } from "@prisma/client";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  corteDocumentosRecentes,
  DURACAO_SESSAO_PACIENTE_HORAS,
  ERRO_SESSAO_PACIENTE,
  expiracaoSessaoPaciente,
  formatoTokenValido,
  TIPOS_DOCUMENTO_LINK,
  type DadosAcesso,
} from "@/lib/acesso-paciente-link";
import { COOKIE_SESSAO_PORTAL, type DonoPortal } from "@/lib/acesso-paciente-portal";
import { mascararCpfDigitacao } from "@/lib/cpf";
import { SALA_ABRE_ANTES_MIN, SALA_FECHA_DEPOIS_MIN } from "@/lib/janela-sala";
import { gerarTokenAcessoOpaco, hashTokenAcesso } from "@/lib/server/acesso-consulta";
import {
  barrarSala,
  comHeadersAcesso,
  erroHttp,
  exigirAceiteDoLink,
  hashIpAcesso,
  iguaisEmTempoConstante,
  opcoesCookie,
  registrarErroAcesso,
  SELECT_CONSULTA_PACIENTE,
  travarTentativas,
  travaVigente,
  type ContextoConsulta,
} from "@/lib/server/acesso-paciente-link";
import { hashCpf } from "@/lib/server/cofre";
import { falha } from "@/lib/server/http";

/** Rota gravada em TentativaAcessoPaciente (auditoria). A trava por CPF vale para o link e para o portal juntos. */
export const ROTA_TENTATIVA_PORTAL = "portal_cpf";

/** Envolve toda rota /api/paciente-cpf/*: headers de segurança também em 4xx/5xx. */
export function rotaDoPortal<R extends Request, P extends object = object>(fn: (req: R, params: P) => Promise<Response>) {
  return async (req: R, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      return comHeadersAcesso(await fn(req, await ctx.params));
    } catch (e) {
      return comHeadersAcesso(falha(e));
    }
  };
}

/* ------------------------------- entrar ------------------------------- */

export type ResultadoPortal =
  | { tipo: "ok"; valorCookie: string; expiraEm: Date }
  | { tipo: "negado" }
  | { tipo: "bloqueado"; ate: Date };

/**
 * Confere CPF + data de nascimento e abre a sessão do portal.
 *
 * O CPF pode existir em dois lugares: PacienteSemConta (agendado por captador,
 * busca pelo hash) e PerfilPaciente (conta do app, CPF guardado em texto). A
 * data é conferida em CADA cadastro, e só entra na sessão o cadastro em que ela
 * bate: um agendamento feito por terceiro não abre a conta antiga da pessoa.
 *
 * As duas buscas e as duas comparações rodam sempre, exista ou não o CPF.
 */
export async function validarAcessoPortal(e: {
  dados: DadosAcesso;
  ip: string;
  userAgent: string | null;
  agora?: Date;
}): Promise<ResultadoPortal> {
  const agora = e.agora ?? new Date();
  const cpfHash = hashCpf(e.dados.cpfDigitos) ?? "";
  const quem = { rota: ROTA_TENTATIVA_PORTAL, cpfHash, ipHash: hashIpAcesso(e.ip), contaIp: e.ip !== "desconhecido", agora };

  return db.$transaction(
    async (tx) => {
      await travarTentativas(tx, quem);
      const ate = await travaVigente(tx, quem);
      if (ate) {
        await tx.tentativaAcessoPaciente.create({
          data: { rota: quem.rota, cpfHash, ipHash: quem.ipHash, sucesso: false, motivo: "bloqueado", criadoEm: agora },
        });
        return { tipo: "bloqueado", ate } as const;
      }

      const semConta = await tx.pacienteSemConta.findUnique({ where: { cpfHash }, select: { id: true, dataNascimento: true } });
      const perfis = await tx.perfilPaciente.findMany({
        where: {
          cpf: { in: [e.dados.cpfDigitos, mascararCpfDigitacao(e.dados.cpfDigitos)] },
          user: { role: "PACIENTE", status: "ativo" },
        },
        select: { userId: true, dataNascimento: true },
        orderBy: { user: { createdAt: "asc" } },
        take: 5,
      });
      const bate = (d: Date | null | undefined) =>
        iguaisEmTempoConstante(d ? d.toISOString().slice(0, 10) : "sem-data", e.dados.dataNascimento);
      const semContaOk = bate(semConta?.dataNascimento);
      const contas = (perfis.length ? perfis : [null]).filter((p) => bate(p?.dataNascimento));
      const dono: DonoPortal = { semContaId: (semContaOk && semConta?.id) || null, contaId: contas[0]?.userId ?? null };

      if (!dono.semContaId && !dono.contaId) {
        const motivo = semConta || perfis.length ? "nascimento_divergente" : "cpf_inexistente";
        const bloqueadoAte = await registrarErroAcesso(tx, quem, motivo);
        return bloqueadoAte ? ({ tipo: "bloqueado", ate: bloqueadoAte } as const) : ({ tipo: "negado" } as const);
      }

      await tx.tentativaAcessoPaciente.create({
        data: { rota: quem.rota, cpfHash, ipHash: quem.ipHash, sucesso: true, motivo: "ok", criadoEm: agora },
      });
      // Consulta agora ou nas próximas horas: a sessão não pode cair no meio da chamada.
      const proxima = await tx.consulta.findFirst({
        where: {
          OR: filtroDoDono(dono),
          status: { in: ["confirmada", "em_espera"] },
          dataInicio: {
            gt: new Date(agora.getTime() - SALA_FECHA_DEPOIS_MIN * 60_000),
            lt: new Date(agora.getTime() + (DURACAO_SESSAO_PACIENTE_HORAS * 60 + SALA_ABRE_ANTES_MIN) * 60_000),
          },
        },
        orderBy: { dataInicio: "desc" },
        select: { dataInicio: true },
      });
      const expiraEm = expiracaoSessaoPaciente(proxima?.dataInicio ?? new Date(0), agora);
      // O id da conta vai DENTRO do valor cujo SHA-256 fica no banco: trocar o id muda o hash e a sessão não existe.
      const valorCookie = dono.contaId ? `${gerarTokenAcessoOpaco()}.${dono.contaId}` : gerarTokenAcessoOpaco();
      await tx.sessaoPacienteCpf.create({
        data: {
          tokenHash: hashTokenAcesso(valorCookie),
          cpfHash,
          pacienteSemContaId: dono.semContaId,
          consultaId: null,
          escopo: "portal",
          expiraEm,
          ipHash: quem.ipHash,
          userAgent: e.userAgent?.slice(0, 200) ?? null,
          ultimoUsoEm: agora,
        },
      });
      return { tipo: "ok", valorCookie, expiraEm } as const;
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

/* ------------------------------- cookie ------------------------------- */

export function gravarCookiePortal(res: NextResponse, valor: string, expiraEm: Date): void {
  res.cookies.set(COOKIE_SESSAO_PORTAL, valor, { ...opcoesCookie(), expires: expiraEm });
}

/** Logout do app (/api/auth/logout): revoga a sessão do portal no banco e apaga o cookie. */
export async function revogarSessaoPortalDoJar(): Promise<void> {
  const jar = await cookies();
  const valor = jar.get(COOKIE_SESSAO_PORTAL)?.value ?? "";
  if (valor) {
    await db.sessaoPacienteCpf.updateMany({
      where: { tokenHash: hashTokenAcesso(valor), escopo: "portal", revogadaEm: null },
      data: { revogadaEm: new Date() },
    });
  }
  jar.set(COOKIE_SESSAO_PORTAL, "", { ...opcoesCookie(), maxAge: 0 });
}

/** Valor do cookie separado em token e id da conta, ou null fora do formato. */
async function lerCookiePortal(): Promise<{ valor: string; contaId: string | null } | null> {
  const valor = (await cookies()).get(COOKIE_SESSAO_PORTAL)?.value ?? "";
  const [token, contaId = null, ...resto] = valor.split(".");
  if (!formatoTokenValido(token) || resto.length || (contaId !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(contaId))) return null;
  return { valor, contaId };
}

/** Revoga a sessão do cookie no banco e apaga o cookie. */
export async function encerrarSessaoPortal(res: NextResponse): Promise<void> {
  const c = await lerCookiePortal();
  if (c) {
    await db.sessaoPacienteCpf.updateMany({
      where: { tokenHash: hashTokenAcesso(c.valor), escopo: "portal", revogadaEm: null },
      data: { revogadaEm: new Date() },
    });
  }
  res.cookies.set(COOKIE_SESSAO_PORTAL, "", { ...opcoesCookie(), maxAge: 0 });
}

/* ------------------------------- sessão ------------------------------- */

export type SessaoPortal = {
  dono: DonoPortal;
  nome: string;
  cpfUltimos4: string | null;
  /** Dados da via impressa de quem não tem conta. */
  semConta: { nomeCompleto: string; cpfCifrado: string; dataNascimento: Date } | null;
};

/** Sessão válida do portal ou null. Conta suspensa, excluída ou com outro CPF derruba o acesso na hora. */
export async function lerSessaoPortal(agora: Date = new Date()): Promise<SessaoPortal | null> {
  const c = await lerCookiePortal();
  if (!c) return null;
  const s = await db.sessaoPacienteCpf.findUnique({
    where: { tokenHash: hashTokenAcesso(c.valor) },
    select: {
      id: true,
      cpfHash: true,
      escopo: true,
      expiraEm: true,
      revogadaEm: true,
      ultimoUsoEm: true,
      pacienteSemConta: {
        select: { id: true, cpfHash: true, cpfUltimos4: true, nomeCompleto: true, cpfCifrado: true, dataNascimento: true },
      },
    },
  });
  if (!s || s.escopo !== "portal" || s.revogadaEm || s.expiraEm.getTime() <= agora.getTime()) return null;

  const p = s.pacienteSemConta && iguaisEmTempoConstante(s.pacienteSemConta.cpfHash, s.cpfHash) ? s.pacienteSemConta : null;
  let conta: { id: string; nome: string; cpf: string } | null = null;
  if (c.contaId) {
    const u = await db.user.findUnique({
      where: { id: c.contaId },
      select: { id: true, nome: true, role: true, status: true, perfilPaciente: { select: { cpf: true } } },
    });
    const cpf = u?.perfilPaciente?.cpf ?? "";
    if (u?.role === "PACIENTE" && u.status === "ativo" && iguaisEmTempoConstante(hashCpf(cpf) ?? "sem-cpf", s.cpfHash)) {
      conta = { id: u.id, nome: u.nome, cpf };
    }
  }
  if (!p && !conta) return null;

  if (!s.ultimoUsoEm || agora.getTime() - s.ultimoUsoEm.getTime() > 5 * 60_000) {
    await db.sessaoPacienteCpf.updateMany({ where: { id: s.id }, data: { ultimoUsoEm: agora } });
  }
  return {
    dono: { semContaId: p?.id ?? null, contaId: conta?.id ?? null },
    nome: conta?.nome ?? p?.nomeCompleto ?? "",
    cpfUltimos4: conta ? conta.cpf.replace(/\D/g, "").slice(-4) : (p?.cpfUltimos4 ?? null),
    semConta: p,
  };
}

export async function exigirSessaoPortal(): Promise<SessaoPortal> {
  const s = await lerSessaoPortal();
  if (!s) throw erroHttp(401, ERRO_SESSAO_PACIENTE);
  return s;
}

/* ----------------------- consultas e documentos ----------------------- */

/** Filtro de dono para Consulta. Nunca vazio: a sessão sempre tem ao menos um cadastro. */
export function filtroDoDono(dono: DonoPortal): Prisma.ConsultaWhereInput[] {
  return [
    ...(dono.semContaId ? [{ pacienteSemContaId: dono.semContaId }] : []),
    ...(dono.contaId ? [{ pacienteId: dono.contaId }] : []),
  ];
}

/** Filtro de receitas/atestados recentes desta pessoa. */
export function filtroDocumentosDoDono(dono: DonoPortal, agora: Date = new Date()): Prisma.DocumentoWhereInput {
  return {
    tipo: { in: [...TIPOS_DOCUMENTO_LINK] },
    createdAt: { gte: corteDocumentosRecentes(agora) },
    OR: [
      ...(dono.semContaId ? [{ consulta: { is: { pacienteSemContaId: dono.semContaId } } }] : []),
      ...(dono.contaId ? [{ pacienteId: dono.contaId }] : []),
    ],
  };
}

export const SELECT_CONSULTA_PORTAL = { ...SELECT_CONSULTA_PACIENTE, cobranca: true } as const;
export type ConsultaPortal = Prisma.ConsultaGetPayload<{ select: typeof SELECT_CONSULTA_PORTAL }>;

/** O participante "paciente" da sala é sempre o usuário ligado à consulta (o técnico, para quem não tem conta). */
export function contextoDaConsulta(s: SessaoPortal, consulta: ConsultaPortal) {
  return {
    consulta,
    usuario: { id: consulta.pacienteId, nome: s.nome, email: "", role: "PACIENTE", precisaTrocarSenha: false },
  } satisfies ContextoConsulta;
}

/** Consulta DESTA pessoa. De outra pessoa: 404 igual a inexistente. */
export async function exigirConsultaDoPortal(consultaId: string) {
  const s = await exigirSessaoPortal();
  const consulta = await db.consulta.findFirst({
    where: { id: consultaId, OR: filtroDoDono(s.dono) },
    select: SELECT_CONSULTA_PORTAL,
  });
  if (!consulta) throw erroHttp(404, "Consulta não encontrada.");
  return contextoDaConsulta(s, consulta);
}

/** Sala e ICE: consulta desta pessoa, com aceite e pagamento confirmado. */
export async function exigirSalaDoPortal(consultaId: string) {
  const s = await exigirConsultaDoPortal(consultaId);
  await exigirAceiteDoLink(s);
  return barrarSala(s) ?? s;
}
