import "server-only";
import type Stripe from "stripe";
import { db } from "@/lib/db";
import { stripe, tipoContaConnect, type TipoContaConnect } from "@/lib/server/stripe";
import { conferirChavesStripe, modoStripe } from "@/lib/stripe-modo";

/**
 * Onboarding do médico no Stripe Connect (Médicos, PR C). Decisão do Alisson
 * 03/11 12:13: cobrança DIRETA na conta conectada do médico (90% dele, 10% de
 * application fee da BION).
 *
 * - A conta fica em PerfilMedico.stripeAccountId (o checkout e o reembolso já
 *   leem dali). Idempotente: se já existe conta no banco, NUNCA cria outra.
 *   Antes de criar, lista as contas Connect (auto-paginação) e reaproveita
 *   qualquer uma cuja metadata aponte para o médico (perfilMedicoId / medicoId,
 *   plataforma 'bion'). Na criação grava essa metadata e usa a idempotency
 *   key `bion-connect-medico-<perfilMedicoId>-<tipo>-<pais>` (sem o e-mail;
 *   a do Stripe expira em ~24 h e exige os MESMOS parâmetros). Se o create
 *   falhar com StripeIdempotencyError, busca de novo pela metadata; se não
 *   achar a conta, devolve 409 `stripe_tente_novamente`.
 *   O update só grava se a coluna ainda estiver vazia (null ou "").
 * - Tipo da conta: tipoContaConnect() (env STRIPE_CONNECT_TIPO_CONTA, padrão
 *   standard). Nada aqui é amarrado a um tipo: Express pede card_payments +
 *   transfers; Standard não aceita capabilities na criação.
 * - Status (charges_enabled, payouts_enabled, details_submitted) gravado no
 *   PerfilMedico (migração 20261103f) pelo retorno do onboarding e pelo webhook
 *   account.updated (/api/stripe/webhook-connect). medicoPodeSerCobrado lê
 *   esse status gravado.
 */

export type StatusContaMedico = {
  conta: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  atualizadoEm: string | null;
  /** requirements.disabled_reason do Stripe (null = sem bloqueio). */
  motivoBloqueio: string | null;
  /** Quantidade de requirements.currently_due (pendências no Stripe). */
  pendencias: number;
  /** Pode receber consulta paga: charges_enabled E payouts_enabled. */
  pronta: boolean;
};

type ListaContas = {
  list(params?: Stripe.AccountListParams): Promise<{ data: Stripe.Account[]; has_more?: boolean }> | AsyncIterable<Stripe.Account>;
};
type ClienteStripe = {
  accounts: Pick<Stripe["accounts"], "create" | "retrieve"> & Partial<ListaContas>;
  accountLinks: Stripe["accountLinks"];
};

export type DepsConnect = { stripe?: () => ClienteStripe; tipo?: TipoContaConnect; agora?: () => Date; chave?: string };

/**
 * Código de erro das rotas de onboarding com as chaves do Stripe misturadas
 * (ex.: sk_live com pk_test). Até 12/2026 era "stripe_chave_live_bloqueada"
 * e recusava toda chave live; a trava saiu com a conta live BR ativada.
 */
export const CODIGO_CHAVES_STRIPE = "stripe_chaves_inconsistentes";
export const CODIGO_TENTE_NOVAMENTE = "stripe_tente_novamente";
export const CODIGO_PLATAFORMA_INCOMPLETA = "stripe_plataforma_incompleta";
export const MSG_TENTE_NOVAMENTE = "Não foi possível concluir o cadastro no Stripe agora. Tente de novo em alguns minutos.";
export const MSG_PLATAFORMA_INCOMPLETA =
  "A BION ainda precisa concluir o cadastro da plataforma no Stripe: documento de identificação e confirmação dos dados. Sem isso o Stripe não abre a conta do médico.";

/**
 * Mesma regra do checkout (conferirChavesStripe): chaves misturadas → erro 503
 * com `codigo` antes de qualquer chamada que cria algo no Stripe. Teste ou
 * live vem só das variáveis. `chave` (testes) troca só STRIPE_SECRET_KEY.
 */
export function exigirChavesCoerentesConnect(chave?: string) {
  const env = chave === undefined ? process.env : { ...process.env, STRIPE_SECRET_KEY: chave };
  if (conferirChavesStripe(env).bloqueios.length) {
    throw Object.assign(new Error("Cadastro no Stripe indisponível no momento."), { status: 503, codigo: CODIGO_CHAVES_STRIPE });
  }
}

/**
 * Em live o Stripe exige HTTPS nas URLs do Account Link. Base http (ex.:
 * NEXT_PUBLIC_APP_URL errada) falharia lá dentro com erro genérico: recusa
 * antes, com mensagem clara no log.
 */
export function baseOnboardingValida(base: string, env: Record<string, string | undefined> = process.env): boolean {
  if (modoStripe(env) !== "live") return true;
  return /^https:\/\//i.test(base.trim());
}

/**
 * A conta gravada não existe NESTE modo do Stripe? (ex.: conta criada com a
 * chave de teste e agora lida com a chave live). O Stripe devolve isso de
 * dois jeitos: "No such account ... similar object exists in test mode"
 * (code resource_missing) OU, sem code nenhum, status 400 "was a test
 * account created with a testmode key". Também cobre conta desconectada
 * (Standard que revogou o acesso da BION).
 */
export function ehContaInexistenteNoModo(e: unknown): boolean {
  const x = e as {
    code?: string;
    raw?: { code?: string; message?: string };
    type?: string;
    statusCode?: number;
    message?: string;
  } | null;
  const code = x?.code ?? x?.raw?.code;
  if (code === "resource_missing" || code === "account_invalid") return true;
  const msg = `${x?.message ?? ""} ${x?.raw?.message ?? ""}`;
  if (/was a test account created with a testmode key|only be used with testmode keys|similar object exists in (test|live) mode/i.test(msg)) {
    return true;
  }
  return x?.statusCode === 403 && /does not have access to account|account.*(revoked|not connected)/i.test(msg);
}

const SEL = {
  id: true,
  stripeAccountId: true,
  stripeChargesEnabled: true,
  stripePayoutsEnabled: true,
  stripeDetailsSubmitted: true,
  stripeContaAtualizadaEm: true,
  stripeMotivoBloqueio: true,
  stripePendencias: true,
} as const;

type PerfilStatus = {
  id: string;
  stripeAccountId: string | null;
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  stripeDetailsSubmitted: boolean;
  stripeContaAtualizadaEm: Date | null;
  stripeMotivoBloqueio?: string | null;
  stripePendencias?: number | null;
};

export function statusDoPerfil(p: PerfilStatus | null): StatusContaMedico {
  const conta = p?.stripeAccountId?.trim() || null;
  const charges = !!conta && !!p?.stripeChargesEnabled;
  const payouts = !!conta && !!p?.stripePayoutsEnabled;
  return {
    conta,
    chargesEnabled: charges,
    payoutsEnabled: payouts,
    detailsSubmitted: !!conta && !!p?.stripeDetailsSubmitted,
    atualizadoEm: p?.stripeContaAtualizadaEm ? p.stripeContaAtualizadaEm.toISOString() : null,
    motivoBloqueio: conta ? p?.stripeMotivoBloqueio ?? null : null,
    pendencias: conta ? Math.max(0, p?.stripePendencias ?? 0) : 0,
    pronta: charges && payouts,
  };
}

/**
 * A plataforma BION ainda não pode criar conta live de médico: o Stripe pede
 * o questionário / documento do dono da plataforma ("complete your platform
 * profile"). Sem isso, o create devolve 400 sem code e o app mostrava erro interno.
 */
export function ehPerfilPlataformaIncompleto(e: unknown): boolean {
  const x = e as { message?: string; raw?: { message?: string } } | null;
  const msg = `${x?.message ?? ""} ${x?.raw?.message ?? ""}`;
  return /complete your platform profile to use Connect/i.test(msg);
}

/** 503 de chaves misturadas, 503 de plataforma incompleta ou 409 de idempotência; null para outros erros. */
export function respostaErroConnect(e: unknown): Response | null {
  if (ehChavesStripeBloqueadas(e)) {
    return Response.json({ erro: "Cadastro no Stripe indisponível no momento.", codigo: CODIGO_CHAVES_STRIPE }, { status: 503 });
  }
  if (ehPerfilPlataformaIncompleto(e)) {
    return Response.json({ erro: MSG_PLATAFORMA_INCOMPLETA, codigo: CODIGO_PLATAFORMA_INCOMPLETA }, { status: 503 });
  }
  const x = e as { codigo?: string; message?: string; status?: number } | null;
  if (x?.codigo === CODIGO_TENTE_NOVAMENTE) {
    return Response.json({ erro: x.message ?? MSG_TENTE_NOVAMENTE, codigo: CODIGO_TENTE_NOVAMENTE }, { status: 409 });
  }
  return null;
}

/** StripeIdempotencyError ou o equivalente (type/rawType idempotency_error), sem depender da classe (mocks). */
export function ehIdempotenciaStripe(e: unknown): boolean {
  const x = e as { name?: string; type?: string; rawType?: string; raw?: { type?: string } } | null;
  return (
    x?.name === "StripeIdempotencyError" ||
    x?.type === "idempotency_error" ||
    x?.rawType === "idempotency_error" ||
    x?.raw?.type === "idempotency_error"
  );
}

/**
 * Chaves misturadas: a nossa (exigirChavesCoerentesConnect, antes do banco) ou
 * a do cliente stripe() do Admin (ChavesStripeBloqueadasError, lançada mais
 * fundo). Conferida pelo nome para não depender da classe (mocks de teste).
 */
export function ehChavesStripeBloqueadas(e: unknown): boolean {
  const x = e as { codigo?: string; name?: string } | null;
  return x?.codigo === CODIGO_CHAVES_STRIPE || x?.name === "ChavesStripeBloqueadasError";
}

function erro(msg: string, status: number) {
  return Object.assign(new Error(msg), { status });
}

async function perfilDoMedico(medicoId: string): Promise<PerfilStatus> {
  const p = await db.perfilMedico.findUnique({ where: { userId: medicoId }, select: SEL });
  if (!p) throw erro("Perfil de médico não encontrado.", 404);
  return p;
}

export async function statusContaMedico(medicoId: string): Promise<StatusContaMedico> {
  return statusDoPerfil(await perfilDoMedico(medicoId));
}

/**
 * País da conta conectada: env STRIPE_CONNECT_PAIS (padrão "BR"). Só aceita
 * código ISO de 2 letras; qualquer outra coisa volta para "BR". Permite testar
 * com a plataforma de teste US/USD sem mudar código.
 */
export function paisContaConnect(valor: string | undefined = process.env.STRIPE_CONNECT_PAIS): string {
  const v = (valor ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(v) ? v : "BR";
}

export type IdsMedicoConnect = { perfilMedicoId: string; medicoId: string };

/**
 * Idempotency key por perfil + tipo + país (sem o e-mail: o médico pode
 * corrigir o e-mail sem invalidar a chave). Tipo e país entram para que uma
 * mudança desses parâmetros não reaproveite uma chave de 24 h com outro body.
 */
export function chaveIdempotenciaConta(
  perfilMedicoId: string,
  tipo: TipoContaConnect = tipoContaConnect(),
  pais: string = paisContaConnect(),
): string {
  return `bion-connect-medico-${perfilMedicoId}-${tipo}-${pais}`;
}

/** Metadata gravada na criação; a busca posterior filtra por ela (Stripe não tem search de accounts). */
export function metadataNovaConta(ids: IdsMedicoConnect): { perfilMedicoId: string; medicoId: string; plataforma: "bion" } {
  return { perfilMedicoId: ids.perfilMedicoId, medicoId: ids.medicoId, plataforma: "bion" };
}

export function contaComMetadataDoMedico(
  conta: { metadata?: Stripe.Metadata | null },
  ids: IdsMedicoConnect,
): boolean {
  const m = conta.metadata ?? {};
  if (m.plataforma && m.plataforma !== "bion") return false;
  return m.perfilMedicoId === ids.perfilMedicoId || m.medicoId === ids.medicoId || m.bionMedicoId === ids.medicoId;
}

/**
 * Lista as contas Connect com auto-paginação e devolve a primeira cuja
 * metadata aponta para este médico. Sem `accounts.list` (cliente de teste
 * antigo) = não achou; o create com a idempotency key cobre o buraco.
 *
 * TODO(Médicos): `accounts.list` lê todas as contas a cada médico novo, o que
 * pesa no limite de taxa com milhares de médicos. Trocar por uma busca no
 * banco ou por um índice próprio, quando houver esse volume.
 */
export async function buscarContaPorMetadata(cli: ClienteStripe, ids: IdsMedicoConnect): Promise<Stripe.Account | null> {
  const metodoListar = cli.accounts.list;
  if (typeof metodoListar !== "function") return null;
  // stripe-node usa `this._makeRequest` dentro de accounts.list: extrair o
  // método e chamá-lo solto perde o `this` (TypeError: Cannot read properties
  // of undefined (reading '_makeRequest')). Por isso o bind em cli.accounts.
  const listar = metodoListar.bind(cli.accounts);

  const combinar = (a: Stripe.Account) => (contaComMetadataDoMedico(a, ids) ? a : null);
  const res = listar({ limit: 100 });
  if (res && typeof (res as AsyncIterable<Stripe.Account>)[Symbol.asyncIterator] === "function") {
    for await (const a of res as AsyncIterable<Stripe.Account>) {
      const achada = combinar(a);
      if (achada) return achada;
    }
    return null;
  }

  let startingAfter: string | undefined;
  let pagina = res as Promise<{ data: Stripe.Account[]; has_more?: boolean }>;
  for (;;) {
    const page = await pagina;
    const data = page?.data ?? [];
    const achada = data.find((a) => contaComMetadataDoMedico(a, ids));
    if (achada) return achada;
    if (!page?.has_more || data.length === 0) return null;
    startingAfter = data[data.length - 1]?.id;
    if (!startingAfter) return null;
    pagina = listar({ limit: 100, starting_after: startingAfter }) as Promise<{ data: Stripe.Account[]; has_more?: boolean }>;
  }
}

export type MedicoConnect = { id: string; email?: string | null; perfilMedicoId?: string };

/** Parâmetros de criação conforme o tipo configurado (sem amarrar a nenhum). */
export function parametrosNovaConta(tipo: TipoContaConnect, medico: MedicoConnect & { perfilMedicoId: string }): Stripe.AccountCreateParams {
  const base: Stripe.AccountCreateParams = {
    type: tipo,
    country: paisContaConnect(),
    metadata: metadataNovaConta({ perfilMedicoId: medico.perfilMedicoId, medicoId: medico.id }),
    ...(medico.email ? { email: medico.email } : {}),
  };
  if (tipo === "express") {
    base.capabilities = { card_payments: { requested: true }, transfers: { requested: true } };
  }
  return base;
}

async function gravarContaNoPerfil(medicoId: string, conta: Stripe.Account, agora: Date): Promise<boolean> {
  const r = await db.perfilMedico.updateMany({
    where: { userId: medicoId, OR: [{ stripeAccountId: null }, { stripeAccountId: "" }] },
    data: { stripeAccountId: conta.id, ...dadosStatus(conta), stripeContaAtualizadaEm: agora },
  });
  return r.count > 0;
}

/** Cria a conta conectada SÓ se ainda não houver uma (banco ou metadata no Stripe). */
export async function garantirContaMedico(
  medico: MedicoConnect,
  deps: DepsConnect = {},
): Promise<{ criada: boolean; status: StatusContaMedico }> {
  const atual = await perfilDoMedico(medico.id);
  exigirChavesCoerentesConnect(deps.chave);
  const cli = (deps.stripe ?? stripe)();
  const gravada = atual.stripeAccountId?.trim();
  if (gravada) {
    // Conta gravada de OUTRO modo (criada com a chave de teste e lida agora
    // com a live) ou desconectada: desvincula e segue para criar a do modo
    // atual. Qualquer outro erro sobe (rede, permissão): nada é apagado.
    try {
      await cli.accounts.retrieve(gravada);
      return { criada: false, status: statusDoPerfil(atual) };
    } catch (e) {
      if (!ehContaInexistenteNoModo(e)) throw e;
      await desvincularContaInvalida(medico.id, gravada, "conta não existe neste modo do Stripe (teste/live) ou foi desconectada");
    }
  }
  const tipo = deps.tipo ?? tipoContaConnect();
  const ids = { perfilMedicoId: atual.id, medicoId: medico.id };
  const pais = paisContaConnect();
  const existente = await buscarContaPorMetadata(cli, ids);
  let conta = existente;
  let criadaAgora = false;
  if (!conta) {
    try {
      conta = await cli.accounts.create(parametrosNovaConta(tipo, { ...medico, perfilMedicoId: atual.id }), {
        idempotencyKey: chaveIdempotenciaConta(atual.id, tipo, pais),
      });
      criadaAgora = true;
    } catch (e) {
      // Chave reutilizada com outros parâmetros, ou create anterior falhou na
      // Stripe e ficou preso na janela de 24 h: tenta reaproveitar a conta.
      if (!ehIdempotenciaStripe(e)) throw e;
      conta = await buscarContaPorMetadata(cli, ids);
      if (!conta) {
        throw Object.assign(new Error(MSG_TENTE_NOVAMENTE), { status: 409, codigo: CODIGO_TENTE_NOVAMENTE });
      }
    }
  }
  await gravarContaNoPerfil(medico.id, conta, (deps.agora ?? (() => new Date()))());
  // `criada` = esta chamada pediu accounts.create (conta nova no Stripe).
  // Reaproveitar metadata ou perder a corrida no updateMany: criada = false.
  const status = await statusContaMedico(medico.id);
  return { criada: criadaAgora && !!status.conta, status };
}

/**
 * Link de onboarding (type account_onboarding). criar=true (POST
 * /api/medico/stripe/conta/link) cria a conta se faltar; criar=false (refresh
 * do retorno, GET) NUNCA cria: sem conta devolve null.
 */
export async function linkOnboardingMedico(
  medico: { id: string; email?: string | null },
  baseUrl: string,
  deps: DepsConnect = {},
  opcoes: { criar?: boolean } = {},
): Promise<{ url: string; expiraEm: string } | null> {
  exigirChavesCoerentesConnect(deps.chave);
  if (!baseOnboardingValida(baseUrl)) {
    console.error("[stripe-connect] modo live exige https nas URLs do onboarding; confira NEXT_PUBLIC_APP_URL");
    throw erro("Cadastro no Stripe indisponível no momento.", 503);
  }
  const criar = opcoes.criar ?? true;
  const status = criar ? (await garantirContaMedico(medico, deps)).status : await statusContaMedico(medico.id);
  if (!status.conta) {
    if (criar) throw erro("Não foi possível criar a conta Stripe agora.", 502);
    return null;
  }
  const base = baseUrl.replace(/\/+$/, "");
  const link = await (deps.stripe ?? stripe)().accountLinks.create({
    account: status.conta,
    type: "account_onboarding",
    refresh_url: `${base}/api/medico/stripe/conta/retorno?refresh=1`,
    return_url: `${base}/api/medico/stripe/conta/retorno`,
  });
  return { url: link.url, expiraEm: new Date(link.expires_at * 1000).toISOString() };
}

/**
 * Desvincula do PerfilMedico uma conta que não serve mais (outro modo do
 * Stripe ou desconectada). Condicional ao MESMO id (não apaga conta nova
 * gravada por outra requisição). Fica registrado na auditoria.
 */
export async function desvincularContaInvalida(medicoId: string, contaId: string, motivo: string): Promise<boolean> {
  const r = await db.perfilMedico.updateMany({
    where: { userId: medicoId, stripeAccountId: contaId },
    data: {
      stripeAccountId: null,
      stripeChargesEnabled: false,
      stripePayoutsEnabled: false,
      stripeDetailsSubmitted: false,
      stripeMotivoBloqueio: null,
      stripePendencias: 0,
      stripeContaAtualizadaEm: new Date(),
    },
  });
  if (r.count > 0) {
    console.warn("[stripe-connect] conta desvinculada do médico:", motivo);
    try {
      const { registrarAudit } = await import("@/lib/server/auth");
      await registrarAudit(null, {
        acao: "STRIPE_CONTA_MEDICO_DESVINCULADA",
        categoria: "pagamento",
        severidade: "warning",
        entidade: "medico",
        entidadeId: medicoId,
        detalhes: `Conta ${contaId} desvinculada: ${motivo}. O médico precisa tocar em "Receber pelo Stripe" de novo.`,
      });
    } catch {
      /* auditoria não bloqueia */
    }
  }
  return r.count > 0;
}

/**
 * Webhook account.application.deauthorized (Connect): o médico desconectou a
 * conta Standard da BION. A conta não pode mais ser lida; marca o perfil como
 * não cobrável (mantém o id para a conciliação e para o médico reconectar).
 */
export async function marcarContaDesconectada(contaId: string, agora = new Date()): Promise<boolean> {
  const id = contaId?.trim();
  if (!id) return false;
  const r = await db.perfilMedico.updateMany({
    where: { stripeAccountId: id },
    data: {
      stripeChargesEnabled: false,
      stripePayoutsEnabled: false,
      stripeMotivoBloqueio: "desconectada_da_bion",
      stripeContaAtualizadaEm: agora,
    },
  });
  return r.count > 0;
}

function dadosStatus(conta: Stripe.Account) {
  return {
    stripeChargesEnabled: !!conta.charges_enabled,
    stripePayoutsEnabled: !!conta.payouts_enabled,
    stripeDetailsSubmitted: !!conta.details_submitted,
    stripeMotivoBloqueio: conta.requirements?.disabled_reason ?? null,
    stripePendencias: conta.requirements?.currently_due?.length ?? 0,
  };
}

/**
 * Grava no PerfilMedico o status de uma conta lida no Stripe (retorno do
 * onboarding ou webhook account.updated). Só atualiza o perfil que JÁ tem
 * essa conta; conta desconhecida = 0 linhas (não cria vínculo novo).
 */
export async function gravarStatusConta(conta: Stripe.Account, agora = new Date()): Promise<boolean> {
  const r = await db.perfilMedico.updateMany({
    where: { stripeAccountId: conta.id },
    data: { ...dadosStatus(conta), stripeContaAtualizadaEm: agora },
  });
  return r.count > 0;
}

/**
 * Webhook account.updated: a ORDEM dos eventos não é garantida, então o
 * payload não é gravado; a conta é relida no Stripe (estado atual) e só então
 * gravada. Conta que não é de nenhum médico: nada é gravado (nem lido).
 */
export async function sincronizarContaDoEvento(contaId: string, deps: DepsConnect = {}): Promise<boolean> {
  const id = contaId?.trim();
  if (!id) return false;
  const dono = await db.perfilMedico.findFirst({ where: { stripeAccountId: id }, select: { userId: true } });
  if (!dono) return false;
  const a = await (deps.stripe ?? stripe)().accounts.retrieve(id);
  return gravarStatusConta(a, (deps.agora ?? (() => new Date()))());
}

/** Relê a conta do médico no Stripe (accounts.retrieve) e grava o status. */
export async function sincronizarContaMedico(medicoId: string, deps: DepsConnect = {}): Promise<StatusContaMedico> {
  const atual = await perfilDoMedico(medicoId);
  const conta = atual.stripeAccountId?.trim();
  if (!conta) return statusDoPerfil(atual);
  let a: Stripe.Account;
  try {
    a = await (deps.stripe ?? stripe)().accounts.retrieve(conta);
  } catch (e) {
    // Conta de outro modo (teste → live) ou desconectada: desvincula para o
    // médico refazer o cadastro no modo atual. Outros erros sobem.
    if (!ehContaInexistenteNoModo(e)) throw e;
    await desvincularContaInvalida(medicoId, conta, "conta não existe neste modo do Stripe (teste/live) ou foi desconectada");
    return statusContaMedico(medicoId);
  }
  await gravarStatusConta(a, (deps.agora ?? (() => new Date()))());
  return statusContaMedico(medicoId);
}
