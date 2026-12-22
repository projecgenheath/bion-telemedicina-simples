import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { UsuarioSessao } from "@/lib/server/auth";
import { aceiteVigentePendente } from "@/lib/server/aceite-termos";
import { exigirChaveCofre, hashCpf } from "@/lib/server/cofre";
import { falha } from "@/lib/server/http";
import { gerarTokenAcessoOpaco, hashTokenAcesso } from "@/lib/server/acesso-consulta";
import { classificarStatusAcesso, HEADERS_SEGURANCA_ACESSO } from "@/lib/acesso-consulta";
import { estadoJanelaSala, janelaSala } from "@/lib/janela-sala";
import { prazoPagamento } from "@/lib/reserva-consulta-logica";
import {
  COOKIE_SESSAO_PACIENTE,
  ERRO_SESSAO_PACIENTE,
  expiracaoSessaoPaciente,
  finalidadeTeleconsultaLink,
  fimDoBloqueio,
  formatoTokenValido,
  BLOQUEIO_ACESSO_MIN,
  MAX_ERROS_ACESSO,
  MAX_ERROS_ACESSO_IP,
  type DadosAcesso,
} from "@/lib/acesso-paciente-link";

/** Tentativas que ficam na auditoria mas não contam como erro de credencial. */
export const MOTIVOS_FORA_DA_TRAVA = ["bloqueado", "turnstile_invalido"];
const ROTA = "link_consulta";

/* ---------------------------- respostas ---------------------------- */

/** Põe os headers de segurança (no-store, no-referrer, noindex) em qualquer resposta. */
export function comHeadersAcesso<T extends Response>(res: T): T {
  for (const [k, v] of Object.entries(HEADERS_SEGURANCA_ACESSO)) res.headers.set(k, v);
  return res;
}

export type CtxLink<P extends object = object> = { params: Promise<{ token: string } & P> };

/** Envolve toda rota /api/c/*: headers de segurança também em 4xx/5xx e erro interno sem detalhe. */
export function rotaDoLink<R extends Request, P extends object = object>(
  fn: (req: R, params: { token: string } & P) => Promise<Response>,
) {
  return async (req: R, ctx: CtxLink<P>): Promise<Response> => {
    try {
      return comHeadersAcesso(await fn(req, await ctx.params));
    } catch (erro) {
      return comHeadersAcesso(falha(erro));
    }
  };
}

export function erroHttp(status: number, mensagem: string): Error {
  return Object.assign(new Error(mensagem), { status });
}

/* ------------------------------ hashes ------------------------------ */

/** Compara em tempo constante. O SHA-256 iguala os tamanhos antes do timingSafeEqual. */
export function iguaisEmTempoConstante(a: string, b: string): boolean {
  const h = (v: string) => crypto.createHash("sha256").update(v, "utf8").digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

/** HMAC do IP: o IP em si nunca é gravado. */
export function hashIpAcesso(ip: string): string {
  exigirChaveCofre();
  return crypto.createHmac("sha256", process.env.BION_COFRE_CHAVE ?? "").update(`bion-acesso-ip:${ip}`).digest("hex");
}

/* ----------------------------- validação ----------------------------- */

export type ResultadoAcesso =
  | { tipo: "ok"; tokenSessao: string; expiraEm: Date; consultaId: string }
  | { tipo: "negado" }
  | { tipo: "bloqueado"; ate: Date };

/** Registra na auditoria uma tentativa que nem chegou à conferência (ex.: Turnstile recusado). */
export async function registrarTentativaRecusada(cpfDigitos: string, ip: string, motivo: string, rota = ROTA): Promise<void> {
  await db.tentativaAcessoPaciente.create({
    data: { rota, cpfHash: hashCpf(cpfDigitos), ipHash: hashIpAcesso(ip), sucesso: false, motivo },
  });
}

/** Quem está tentando. Sem IP confiável (contaIp false), travar por IP bloquearia todo mundo. */
export type Tentativa = { rota: string; cpfHash: string; ipHash: string; contaIp: boolean; agora: Date };

/** Põe em fila as tentativas com o mesmo CPF, IP ou link. Ordem fixa: nunca se travam mutuamente. */
export async function travarTentativas(tx: Prisma.TransactionClient, t: Tentativa, extras: string[] = []): Promise<void> {
  for (const chave of [`acesso-cpf:${t.cpfHash}`, `acesso-ip:${t.ipHash}`, ...extras].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chave}::text))`;
  }
}

/** Fim do bloqueio em vigor para este CPF ou IP (link e portal contam juntos), ou null. */
export async function travaVigente(tx: Prisma.TransactionClient, t: Tentativa): Promise<Date | null> {
  const trava = await tx.tentativaAcessoPaciente.findFirst({
    where: {
      bloqueadoAte: { gt: t.agora },
      OR: [
        { cpfHash: t.cpfHash, motivo: { contains: "trava_cpf" } },
        ...(t.contaIp ? [{ ipHash: t.ipHash, motivo: { contains: "trava_ip" } }] : []),
      ],
    },
    orderBy: { bloqueadoAte: "desc" },
    select: { bloqueadoAte: true },
  });
  return trava?.bloqueadoAte ?? null;
}

/** Grava o erro e, no 5º do CPF (20º do IP), bloqueia. Devolve o fim do bloqueio, ou null. */
export async function registrarErroAcesso(
  tx: Prisma.TransactionClient,
  t: Tentativa,
  motivo: string,
  travasExtras: string[] = [],
): Promise<Date | null> {
  const inicioJanela = new Date(t.agora.getTime() - BLOQUEIO_ACESSO_MIN * 60_000);
  const falhou = { sucesso: false, motivo: { notIn: MOTIVOS_FORA_DA_TRAVA } };
  const ultimoAcerto = await tx.tentativaAcessoPaciente.findFirst({
    where: { cpfHash: t.cpfHash, sucesso: true, criadoEm: { gt: inicioJanela } },
    orderBy: { criadoEm: "desc" },
    select: { criadoEm: true },
  });
  const errosCpf =
    1 + (await tx.tentativaAcessoPaciente.count({ where: { cpfHash: t.cpfHash, ...falhou, criadoEm: { gt: ultimoAcerto?.criadoEm ?? inicioJanela } } }));
  const errosIp = t.contaIp
    ? 1 + (await tx.tentativaAcessoPaciente.count({ where: { ipHash: t.ipHash, ...falhou, criadoEm: { gt: inicioJanela } } }))
    : 0;
  const travas = [
    ...(errosCpf >= MAX_ERROS_ACESSO ? ["trava_cpf"] : []),
    ...(errosIp >= MAX_ERROS_ACESSO_IP ? ["trava_ip"] : []),
    ...travasExtras,
  ];
  const bloqueadoAte = travas.length ? fimDoBloqueio(t.agora) : null;
  await tx.tentativaAcessoPaciente.create({
    data: {
      rota: t.rota,
      cpfHash: t.cpfHash,
      ipHash: t.ipHash,
      sucesso: false,
      motivo: [motivo, ...travas].join("+"),
      bloqueadoAte,
      criadoEm: t.agora,
    },
  });
  return bloqueadoAte;
}

/**
 * Confere link + CPF + data de nascimento e abre a sessão.
 *
 * Tudo numa transação com travas por CPF, link e IP: tentativas em paralelo
 * entram em fila e não furam o limite de 5. O chamador recebe só
 * ok/negado/bloqueado; o motivo real fica na auditoria.
 */
export async function validarAcessoPaciente(e: {
  token: string;
  dados: DadosAcesso;
  ip: string;
  userAgent: string | null;
  agora?: Date;
}): Promise<ResultadoAcesso> {
  const agora = e.agora ?? new Date();
  const cpfHash = hashCpf(e.dados.cpfDigitos) ?? "";
  const ipHash = hashIpAcesso(e.ip);
  const quem: Tentativa = { rota: ROTA, cpfHash, ipHash, contaIp: e.ip !== "desconhecido", agora };
  const tokenHash = hashTokenAcesso(e.token);

  return db.$transaction(
    async (tx) => {
      await travarTentativas(tx, quem, [`acesso-link:${tokenHash}`]);

      const acesso = await tx.acessoConsulta.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          expiraEm: true,
          revogadoEm: true,
          bloqueadoAte: true,
          tentativasFalhas: true,
          consulta: {
            select: {
              id: true,
              dataInicio: true,
              pacienteSemContaId: true,
              pacienteSemConta: { select: { cpfHash: true, dataNascimento: true } },
            },
          },
        },
      });

      // 1. Já bloqueado? Nem confere os dados (e não prolonga o bloqueio).
      const ate = [await travaVigente(tx, quem), acesso?.bloqueadoAte]
        .filter((d): d is Date => !!d && d.getTime() > agora.getTime())
        .sort((a, b) => b.getTime() - a.getTime())[0];
      if (ate) {
        await tx.tentativaAcessoPaciente.create({
          data: { rota: ROTA, cpfHash, ipHash, sucesso: false, motivo: "bloqueado", criadoEm: agora },
        });
        return { tipo: "bloqueado", ate } as const;
      }

      // 2. Confere. As duas comparações rodam SEMPRE, mesmo sem link (valores falsos).
      const p = acesso?.consulta.pacienteSemConta ?? null;
      const cpfOk = iguaisEmTempoConstante(p?.cpfHash ?? "sem-paciente", cpfHash);
      const nascOk = iguaisEmTempoConstante(
        p ? p.dataNascimento.toISOString().slice(0, 10) : "sem-data",
        e.dados.dataNascimento,
      );
      const statusLink = classificarStatusAcesso(acesso, agora);

      if (acesso && p && statusLink === "ativo" && cpfOk && nascOk) {
        await tx.tentativaAcessoPaciente.create({
          data: { rota: ROTA, cpfHash, ipHash, sucesso: true, motivo: "ok", criadoEm: agora },
        });
        await tx.acessoConsulta.update({
          where: { id: acesso.id },
          data: { tentativasFalhas: 0, bloqueadoAte: null, ultimoAcessoEm: agora },
        });
        const tokenSessao = gerarTokenAcessoOpaco();
        const expiraEm = expiracaoSessaoPaciente(acesso.consulta.dataInicio, agora);
        await tx.sessaoPacienteCpf.create({
          data: {
            tokenHash: hashTokenAcesso(tokenSessao),
            cpfHash,
            pacienteSemContaId: acesso.consulta.pacienteSemContaId,
            consultaId: acesso.consulta.id,
            escopo: "consulta",
            expiraEm,
            ipHash,
            userAgent: e.userAgent?.slice(0, 200) ?? null,
            ultimoUsoEm: agora,
          },
        });
        return { tipo: "ok", tokenSessao, expiraEm, consultaId: acesso.consulta.id } as const;
      }

      // 3. Errou: conta e, no 5º erro, bloqueia.
      // Bloqueio anterior já vencido (senão teria parado no passo 1): recomeça a contagem do link.
      const errosLink = acesso ? (acesso.bloqueadoAte ? 1 : acesso.tentativasFalhas + 1) : 0;

      const motivo = !acesso
        ? "link_inexistente"
        : statusLink !== "ativo"
          ? `link_${statusLink}`
          : !p
            ? "sem_paciente"
            : !cpfOk
              ? "cpf_divergente"
              : "nascimento_divergente";
      const bloqueadoAte = await registrarErroAcesso(tx, quem, motivo, errosLink >= MAX_ERROS_ACESSO ? ["trava_link"] : []);
      if (acesso) {
        await tx.acessoConsulta.update({
          where: { id: acesso.id },
          data: { tentativasFalhas: errosLink, bloqueadoAte: errosLink >= MAX_ERROS_ACESSO ? bloqueadoAte : null },
        });
      }
      return bloqueadoAte ? ({ tipo: "bloqueado", ate: bloqueadoAte } as const) : ({ tipo: "negado" } as const);
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

/* ------------------------------ cookie ------------------------------ */

export const opcoesCookie = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
});

export function gravarCookieSessao(res: NextResponse, tokenSessao: string, expiraEm: Date): void {
  res.cookies.set(COOKIE_SESSAO_PACIENTE, tokenSessao, { ...opcoesCookie(), expires: expiraEm });
}

/** Revoga a sessão do cookie no banco e apaga o cookie. */
export async function encerrarSessaoPaciente(res: NextResponse): Promise<void> {
  const valor = (await cookies()).get(COOKIE_SESSAO_PACIENTE)?.value;
  if (formatoTokenValido(valor)) {
    await db.sessaoPacienteCpf.updateMany({
      where: { tokenHash: hashTokenAcesso(valor), revogadaEm: null },
      data: { revogadaEm: new Date() },
    });
  }
  res.cookies.set(COOKIE_SESSAO_PACIENTE, "", { ...opcoesCookie(), maxAge: 0 });
}

/* ------------------------------ sessão ------------------------------ */

const SELECT_SESSAO = {
  id: true,
  cpfHash: true,
  escopo: true,
  expiraEm: true,
  revogadaEm: true,
  ultimoUsoEm: true,
  consultaId: true,
  pacienteSemContaId: true,
  consulta: {
    select: {
      id: true,
      pacienteId: true,
      pacienteSemContaId: true,
      medicoId: true,
      especialidade: true,
      dataInicio: true,
      status: true,
      pago: true,
      valor: true,
      tipoAtendimento: true,
      createdAt: true,
      captadorId: true,
      medico: { select: { nome: true, perfilMedico: { select: { crm: true, stripeAccountId: true } } } },
      pagamento: { select: { id: true, status: true, gatewayRef: true, stripeCheckoutSessionId: true, stripeContaMedico: true } },
      pacienteSemConta: { select: { nomeCompleto: true, cpfHash: true, cpfCifrado: true, dataNascimento: true } },
      acessoConsulta: { select: { tokenHash: true, expiraEm: true, revogadoEm: true } },
    },
  },
} as const;

/** O que as telas do paciente precisam de uma consulta (link e portal por CPF). */
export const SELECT_CONSULTA_PACIENTE = SELECT_SESSAO.consulta.select;

const buscarSessao = (tokenHash: string) => db.sessaoPacienteCpf.findUnique({ where: { tokenHash }, select: SELECT_SESSAO });
type LinhaSessao = NonNullable<Awaited<ReturnType<typeof buscarSessao>>>;
export type SessaoDoLink = {
  consulta: NonNullable<LinhaSessao["consulta"]>;
  paciente: NonNullable<NonNullable<LinhaSessao["consulta"]>["pacienteSemConta"]>;
  /** Usuário técnico (sem login) ligado à consulta: é o participante "paciente" da sala. */
  usuario: UsuarioSessao;
};

/** Consulta já conferida como desta pessoa, venha do link ou do portal por CPF. */
export type ContextoConsulta = Pick<SessaoDoLink, "consulta" | "usuario">;

/** Resumo da consulta para a tela do paciente (whitelist; sem CPF nem dado clínico). */
export function resumoConsultaPaciente(c: SessaoDoLink["consulta"], agora: Date = new Date()) {
  const { abreEm, fechaEm } = janelaSala(c.dataInicio);
  return {
    consulta: {
      id: c.id,
      medico: c.medico.nome,
      crm: c.medico.perfilMedico?.crm ?? null,
      especialidade: c.especialidade,
      dataInicio: c.dataInicio.toISOString(),
      valor: c.valor,
      status: c.status,
      pago: c.pago,
      reservaExpiraEm: !c.pago && c.status === "em_espera" ? prazoPagamento(c).toISOString() : null,
    },
    sala: {
      estado: estadoJanelaSala(c.dataInicio, agora),
      abreEm: new Date(abreEm).toISOString(),
      fechaEm: new Date(fechaEm).toISOString(),
    },
  };
}

/**
 * Sessão do cookie, válida SÓ para a consulta do link da URL. Revogar ou
 * reemitir o link derruba a sessão na requisição seguinte. Qualquer
 * divergência é o mesmo 401.
 */
export async function exigirSessaoDoLink(token: string, agora: Date = new Date()): Promise<SessaoDoLink> {
  const valor = (await cookies()).get(COOKIE_SESSAO_PACIENTE)?.value;
  if (!formatoTokenValido(token) || !formatoTokenValido(valor)) throw erroHttp(401, ERRO_SESSAO_PACIENTE);
  const s = await buscarSessao(hashTokenAcesso(valor));
  const c = s?.consulta;
  const link = c?.acessoConsulta;
  const paciente = c?.pacienteSemConta;
  const valida =
    !!s && !!c && !!link && !!paciente &&
    s.escopo === "consulta" &&
    !s.revogadaEm &&
    s.expiraEm.getTime() > agora.getTime() &&
    s.consultaId === c.id &&
    s.pacienteSemContaId === c.pacienteSemContaId &&
    iguaisEmTempoConstante(s.cpfHash, paciente.cpfHash) &&
    iguaisEmTempoConstante(link.tokenHash, hashTokenAcesso(token)) &&
    // Erros de terceiros no link não derrubam quem já entrou: aqui só vale vencido/revogado.
    classificarStatusAcesso({ expiraEm: link.expiraEm, revogadoEm: link.revogadoEm }, agora) === "ativo";
  if (!valida) throw erroHttp(401, ERRO_SESSAO_PACIENTE);

  if (!s.ultimoUsoEm || agora.getTime() - s.ultimoUsoEm.getTime() > 5 * 60_000) {
    await db.sessaoPacienteCpf.updateMany({ where: { id: s.id }, data: { ultimoUsoEm: agora } });
  }
  return {
    consulta: c,
    paciente,
    usuario: { id: c.pacienteId, nome: paciente.nomeCompleto, email: "", role: "PACIENTE", precisaTrocarSenha: false },
  };
}

/** Falta o aceite dos termos/privacidade vigentes ou o de teleconsulta DESTA consulta? */
export async function aceitePendenteDoLink(s: ContextoConsulta): Promise<boolean> {
  if (await aceiteVigentePendente(s.usuario.id, "PACIENTE")) return true;
  const linha = await db.consentimento.findFirst({
    where: { quem: s.usuario.id, aceito: true, finalidade: finalidadeTeleconsultaLink(s.consulta.id) },
    select: { id: true },
  });
  return !linha;
}

export async function exigirAceiteDoLink(s: ContextoConsulta): Promise<void> {
  if (await aceitePendenteDoLink(s)) {
    throw erroHttp(403, "Para continuar, aceite os termos e o atendimento por vídeo.");
  }
}

/** Sem pagamento confirmado não há sala nem ICE: 402. */
export function barrarSala(s: ContextoConsulta): Response | null {
  if (s.consulta.pago) return null;
  return NextResponse.json(
    { erro: "Pagamento pendente: pague a consulta para entrar na sala.", motivo: "pagamento_pendente", acao: "pagar" },
    { status: 402 },
  );
}

/** Sala: além da sessão, exige aceite e pagamento confirmado. */
export async function exigirSalaDoLink(token: string): Promise<SessaoDoLink | Response> {
  const s = await exigirSessaoDoLink(token);
  await exigirAceiteDoLink(s);
  return barrarSala(s) ?? s;
}
