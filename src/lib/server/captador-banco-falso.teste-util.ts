/**
 * Banco em memória para os testes de captadores: só o pedaço da API do Prisma
 * que o fluxo de comissão usa. Relações são getters; `select` é ignorado.
 */
type Linha = Record<string, unknown>;
type Where = Record<string, unknown> | undefined;

const PADROES: Record<string, () => Linha> = {
  consulta: () => ({ status: "confirmada", pago: false, clinicaId: null, captadorId: null, vinculoCaptadorId: null, pacienteSemContaId: null, consultaOrigemId: null, agendadoPorUserId: null, reembolsoAutomaticoEm: null }),
  pagamento: () => ({ gatewayRef: null, comissaoBionPct: null, confirmadoEm: null }),
  vinculoCaptadorPaciente: () => ({ consultaOrigemId: null, reservadoEm: new Date(), ativadoEm: null, expiraEm: null }),
  comissaoCaptador: () => ({ repasseCaptadorId: null, pagaEm: null, estornadaEm: null, motivoEstorno: null }),
  repasseCaptador: () => ({ valorTotalCentavos: 0, quantidadeConsultas: 0, observacao: null, comprovanteRef: null, pagoEm: null, pagoPorId: null, canceladoEm: null }),
  eventoConsulta: () => ({ em: new Date(), corrigidoEm: null }),
  reembolso: () => ({ origem: "automatico", respostaAdmin: null, justificativa: null, decididoEm: null }),
};
/** relação → [modelo, coluna local, coluna do outro lado] */
const RELACOES: Record<string, Record<string, [string, string, string]>> = {
  pagamento: { consulta: ["consulta", "consultaId", "id"] },
  consulta: {
    pagamento: ["pagamento", "id", "consultaId"],
    pacienteSemConta: ["pacienteSemConta", "pacienteSemContaId", "id"],
    vinculoCaptador: ["vinculoCaptadorPaciente", "vinculoCaptadorId", "id"],
    paciente: ["user", "pacienteId", "id"],
  },
  user: { perfilPaciente: ["perfilPaciente", "id", "userId"] },
  vinculoCaptadorPaciente: { captador: ["perfilCaptador", "captadorId", "id"] },
  comissaoCaptador: { consulta: ["consulta", "consultaId", "id"] },
  repasseCaptador: { captador: ["perfilCaptador", "captadorId", "id"], pagoPor: ["user", "pagoPorId", "id"] },
  reembolso: { pagamento: ["pagamento", "pagamentoId", "id"] },
};

export function criarBancoFalso() {
  const tabelas = new Map<string, Linha[]>();
  const tab = (m: string) => tabelas.get(m) ?? tabelas.set(m, []).get(m)!;
  let seq = 0;

  const expor = (modelo: string, l: Linha | undefined): Linha | null => {
    if (!l) return null;
    const r = { ...l };
    for (const [nome, [outro, local, remoto]] of Object.entries(RELACOES[modelo] ?? {})) {
      Object.defineProperty(r, nome, {
        enumerable: false,
        get: () => (l[local] == null ? null : expor(outro, tab(outro).find((x) => x[remoto] === l[local]))),
      });
    }
    if (modelo === "consulta") {
      Object.defineProperty(r, "eventos", { enumerable: false, get: () => tab("eventoConsulta").filter((e) => e.consultaId === l.id) });
    }
    return r;
  };
  const num = (v: unknown) => (v instanceof Date ? v.getTime() : (v as number));
  const bate = (modelo: string, l: Linha, w: Where): boolean =>
    Object.entries(w ?? {}).every(([k, c]) => {
      if (c === undefined) return true;
      if (k === "OR") return (c as Where[]).some((x) => bate(modelo, l, x));
      const rel = RELACOES[modelo]?.[k];
      if (rel) {
        const alvo = tab(rel[0]).find((x) => x[rel[2]] === l[rel[1]]);
        return !!alvo && bate(rel[0], alvo, c as Where);
      }
      const v = l[k] ?? null;
      if (c === null || typeof c !== "object" || c instanceof Date) return num(v) === num(c);
      return Object.entries(c as Linha).every(([op, x]) => {
        if (op === "in") return (x as unknown[]).includes(v);
        if (op === "notIn") return !(x as unknown[]).includes(v);
        if (op === "not") return v !== x;
        if (op === "startsWith") return typeof v === "string" && v.startsWith(x as string);
        if (v === null) return false;
        if (op === "gt") return num(v) > num(x);
        if (op === "gte") return num(v) >= num(x);
        if (op === "lt") return num(v) < num(x);
        if (op === "lte") return num(v) <= num(x);
        throw new Error(`banco falso: operador ${op}`);
      });
    });

  type Args = { where?: Where; data?: Linha; by?: string[]; _sum?: Linha };
  const agregar = (ls: Linha[], a: Args) => ({
    _count: { _all: ls.length },
    _sum: Object.fromEntries(
      Object.keys(a._sum ?? {}).map((k) => [k, ls.length ? ls.reduce((s, l) => s + (l[k] as number), 0) : null]),
    ),
  });
  const modelo = (m: string) => {
    const achar = (w: Where) => tab(m).filter((l) => bate(m, l, w));
    const exigir = (l: Linha | null) => {
      if (!l) throw new Error(`banco falso: ${m} não encontrado`);
      return l;
    };
    const findFirst = async (a: Args = {}) => expor(m, achar(a.where)[0]);
    return {
      findFirst,
      findUnique: findFirst,
      findUniqueOrThrow: async (a: Args) => exigir(await findFirst(a)),
      findMany: async (a: Args = {}) => achar(a.where).map((l) => expor(m, l)),
      count: async (a: Args = {}) => achar(a.where).length,
      create: async (a: Args) => {
        if (m === "comissaoCaptador" && tab(m).some((l) => l.consultaId === a.data!.consultaId)) {
          throw Object.assign(new Error("consultaId duplicado"), { code: "P2002" });
        }
        const l = { id: `${m}-${++seq}`, criadoEm: new Date(), ...PADROES[m]?.(), ...a.data };
        tab(m).push(l);
        return expor(m, l);
      },
      update: async (a: Args) => expor(m, Object.assign(exigir(achar(a.where)[0] ?? null), a.data)),
      updateMany: async (a: Args) => {
        const ls = achar(a.where);
        ls.forEach((l) => Object.assign(l, a.data));
        return { count: ls.length };
      },
      aggregate: async (a: Args) => agregar(achar(a.where), a),
      groupBy: async (a: Args) => {
        const k = a.by![0];
        const ls = achar(a.where);
        return [...new Set(ls.map((l) => l[k]))].map((v) => ({ [k]: v, ...agregar(ls.filter((l) => l[k] === v), a) }));
      },
    };
  };

  const banco: unknown = new Proxy(
    {},
    {
      get: (_t, p) => {
        if (p === "$executeRaw" || p === "$queryRaw") return async () => 1;
        if (p === "$transaction") {
          return async (fn: (tx: unknown) => Promise<unknown>) => {
            const antes = new Map([...tabelas].map(([k, ls]) => [k, ls.map((l) => ({ ...l }))]));
            try {
              return await fn(banco);
            } catch (e) {
              tabelas.clear();
              antes.forEach((ls, k) => tabelas.set(k, ls));
              throw e;
            }
          };
        }
        return typeof p === "string" && p !== "then" ? modelo(p) : undefined;
      },
    },
  );
  return banco;
}
