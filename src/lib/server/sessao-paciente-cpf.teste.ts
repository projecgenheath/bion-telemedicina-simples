/**
 * CPF + data de nascimento (/entrar) abrindo o painel completo do paciente (/paciente).
 * Banco e cookies simulados; nenhuma chamada real.
 * Rodar: bun --conditions=react-server test ./src/lib/server/sessao-paciente-cpf.teste.ts
 */
import { beforeEach, describe, expect, mock, test } from "bun:test";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";

process.env.BION_COFRE_CHAVE = Buffer.alloc(32, 7).toString("base64");
delete process.env.NEXT_PUBLIC_SUPABASE_URL;

type Linha = Record<string, unknown>;
const jar = new Map<string, string>();
mock.module("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
    set: (n: string, v: string, o?: { maxAge?: number }) => {
      if (!v || o?.maxAge === 0) jar.delete(n);
      else jar.set(n, v);
    },
    delete: (n: string) => void jar.delete(n),
  }),
}));
mock.module("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }), signOut: async () => {} } }),
}));

const { hashCpf } = await import("@/lib/server/cofre");
const { hashTokenAcesso, gerarTokenAcessoOpaco } = await import("@/lib/server/acesso-consulta");

const CPF_A = "52998224725"; // só em PacienteSemConta (captador)
const CPF_B = "11144477735"; // conta do app
const CPF_C = "39053344705"; // conta do app + cadastro sem conta
const NASC = "1990-05-20";

let usuarios: Linha[] = [];
let semConta: Linha[] = [];
let consultas: Linha[] = [];
let sessoesCpf: Linha[] = [];
let sessoesLegado: Linha[] = [];
let vinculos: Linha[] = [];

const OPS = ["gt", "gte", "lt", "in", "notIn", "endsWith", "not"];
function casa(l: Linha | null | undefined, where: Linha): boolean {
  if (!l) return false;
  return Object.entries(where).every(([k, c]) => {
    if (k === "OR") return (c as Linha[]).some((w) => casa(l, w));
    const v = l[k];
    if (!c || typeof c !== "object" || c instanceof Date) return v === c;
    const ops = Object.keys(c);
    if (!ops.some((o) => OPS.includes(o))) return casa(v as Linha, c as Linha);
    return Object.entries(c).every(([op, alvo]) => {
      if (op === "in") return (alvo as unknown[]).includes(v);
      if (op === "notIn") return !(alvo as unknown[]).includes(v);
      if (op === "endsWith") return typeof v === "string" && v.endsWith(alvo as string);
      if (op === "not") return v !== alvo;
      throw new Error("operador não simulado: " + op);
    });
  });
}
const ordenar = (ls: Linha[], orderBy?: Linha) => {
  if (!orderBy) return ls;
  const [k, dir] = Object.entries(orderBy)[0] as [string, string];
  return [...ls].sort((a, b) => {
    const x = (a[k] as Date)?.getTime?.() ?? 0;
    const y = (b[k] as Date)?.getTime?.() ?? 0;
    return dir === "desc" ? y - x : x - y;
  });
};
const tabela = (ler: () => Linha[], ligar: (l: Linha) => Linha = (l) => l) => {
  const achar = (where: Linha = {}) => ler().map((l) => [l, ligar(l)] as const).filter(([, x]) => casa(x, where));
  return {
    findUnique: async ({ where }: { where: Linha }) => achar(where)[0]?.[1] ?? null,
    findFirst: async ({ where, orderBy }: { where?: Linha; orderBy?: Linha } = {}) =>
      ordenar(achar(where).map(([, x]) => x), orderBy)[0] ?? null,
    findMany: async ({ where, orderBy }: { where?: Linha; orderBy?: Linha } = {}) => ordenar(achar(where).map(([, x]) => x), orderBy),
    create: async ({ data }: { data: Linha }) => {
      const l = { id: crypto.randomUUID(), createdAt: new Date(), revogadaEm: null, ...data };
      ler().push(l);
      return l;
    },
    updateMany: async ({ where, data }: { where: Linha; data: Linha }) => {
      const ls = achar(where);
      ls.forEach(([l]) => Object.assign(l, data));
      return { count: ls.length };
    },
    deleteMany: async ({ where }: { where: Linha }) => {
      const ids = new Set(achar(where).map(([l]) => l));
      const antes = ler().length;
      for (const l of [...ids]) ler().splice(ler().indexOf(l), 1);
      return { count: antes - ler().length };
    },
  };
};
const fakeDb: Linha = {
  user: tabela(() => usuarios, (u) => ({ ...u, perfilPaciente: u.perfilPaciente ?? null })),
  pacienteSemConta: tabela(() => semConta),
  consulta: tabela(() => consultas, (c) => ({ ...c, paciente: usuarios.find((u) => u.id === c.pacienteId) ?? null })),
  sessaoPacienteCpf: tabela(() => sessoesCpf, (s) => ({ ...s, pacienteSemConta: semConta.find((p) => p.id === s.pacienteSemContaId) ?? null })),
  sessao: tabela(() => sessoesLegado, (s) => ({ ...s, user: usuarios.find((u) => u.id === s.userId) })),
  vinculoCaptadorPaciente: tabela(() => vinculos),
};
(globalThis as unknown as { prisma: unknown }).prisma = fakeDb;

const auth = await import("@/lib/server/auth");
const S = await import("@/lib/server/sessao-paciente-cpf");

const dia = (d: string) => new Date(d + "T00:00:00.000Z");
function abrirPortal(p: { cpf: string; semContaId?: string | null; contaId?: string | null; revogada?: boolean; expirada?: boolean }) {
  const token = gerarTokenAcessoOpaco();
  const valor = p.contaId ? `${token}.${p.contaId}` : token;
  sessoesCpf.push({
    id: crypto.randomUUID(),
    tokenHash: hashTokenAcesso(valor),
    cpfHash: hashCpf(p.cpf),
    pacienteSemContaId: p.semContaId ?? null,
    escopo: "portal",
    expiraEm: new Date(Date.now() + (p.expirada ? -1000 : 3_600_000)),
    revogadaEm: p.revogada ? new Date() : null,
    ultimoUsoEm: new Date(),
  });
  jar.set("bion_paciente_portal", valor);
}

beforeEach(() => {
  jar.clear();
  usuarios = [
    { id: "tecA", nome: "Maria Teste", email: "pac.a@sem-login.bion.internal", senhaHash: "sem-login:", role: "PACIENTE", status: "ativo", precisaTrocarSenha: false },
    { id: "tecC", nome: "Carlos Teste", email: "pac.c@sem-login.bion.internal", senhaHash: "sem-login:", role: "PACIENTE", status: "ativo", precisaTrocarSenha: false },
    { id: "contaB", nome: "Bruno Teste", email: "bruno@example.com", senhaHash: "x", role: "PACIENTE", status: "ativo", precisaTrocarSenha: true, supabaseId: null, perfilPaciente: { cpf: CPF_B, dataNascimento: dia(NASC) } },
    { id: "contaC", nome: "Carlos Teste", email: "carlos@example.com", senhaHash: "x", role: "PACIENTE", status: "ativo", precisaTrocarSenha: false, supabaseId: null, perfilPaciente: { cpf: CPF_C, dataNascimento: dia(NASC) } },
    { id: "med1", nome: "Dra. Ana", email: "ana@example.com", senhaHash: "x", role: "MEDICO", status: "ativo", precisaTrocarSenha: false },
    { id: "cap1", nome: "Captador", email: "cap@example.com", senhaHash: "x", role: "CAPTADOR", status: "ativo", precisaTrocarSenha: false },
  ];
  semConta = [
    { id: "pscA", cpfHash: hashCpf(CPF_A), cpfUltimos4: "4725", nomeCompleto: "Maria Teste", cpfCifrado: "x", dataNascimento: dia(NASC) },
    { id: "pscC", cpfHash: hashCpf(CPF_C), cpfUltimos4: "4705", nomeCompleto: "Carlos Teste", cpfCifrado: "x", dataNascimento: dia(NASC) },
  ];
  consultas = [
    { id: "cA", pacienteId: "tecA", pacienteSemContaId: "pscA", captadorId: "capP", medicoId: "med1", createdAt: new Date() },
    { id: "cB", pacienteId: "contaB", pacienteSemContaId: null, medicoId: "med1", createdAt: new Date() },
    { id: "cC1", pacienteId: "contaC", pacienteSemContaId: null, medicoId: "med1", createdAt: new Date() },
    { id: "cC2", pacienteId: "tecC", pacienteSemContaId: "pscC", captadorId: "capP", medicoId: "med1", createdAt: new Date() },
    { id: "cOutro", pacienteId: "outro", pacienteSemContaId: "pscOutro", medicoId: "med1", createdAt: new Date() },
  ];
  sessoesCpf = [];
  sessoesLegado = [];
  vinculos = [];
});

describe("sessão por CPF vira sessão de PACIENTE do painel completo", () => {
  test("PacienteSemConta (captador): sessão é o usuário técnico das consultas dele, role PACIENTE, sem e-mail técnico", async () => {
    abrirPortal({ cpf: CPF_A, semContaId: "pscA" });
    const s = await auth.getSessao();
    expect(s?.id).toBe("tecA");
    expect(s?.role).toBe("PACIENTE");
    expect(s?.email).toBe("");
    expect(s?.precisaTrocarSenha).toBe(false);
    expect(S.ehSessaoCpf(s)).toBe(true);
    expect(s && S.whereConsultasDoPaciente(s)).toEqual({ OR: [{ pacienteId: "tecA" }, { pacienteSemContaId: "pscA" }] });
  });

  test("conta do app (User PACIENTE, inclusive antiga com troca de senha pendente): sessão é a própria conta", async () => {
    abrirPortal({ cpf: CPF_B, contaId: "contaB" });
    const s = await auth.getSessao();
    expect(s?.id).toBe("contaB");
    expect(s?.role).toBe("PACIENTE");
    expect(s?.email).toBe("bruno@example.com");
    // Entrou por CPF: não passa pela troca obrigatória de senha (não usou senha).
    expect(s?.precisaTrocarSenha).toBe(false);
    expect(s && S.whereConsultasDoPaciente(s)).toEqual({ pacienteId: "contaB" });
  });

  test("conta + cadastro sem conta: sessão é a conta e enxerga também as consultas do captador", async () => {
    abrirPortal({ cpf: CPF_C, semContaId: "pscC", contaId: "contaC" });
    const s = (await auth.getSessao())!;
    expect(s.id).toBe("contaC");
    expect(S.whereConsultasDoPaciente(s)).toEqual({ OR: [{ pacienteId: "contaC" }, { pacienteSemContaId: "pscC" }] });
    expect(S.whereDocumentosDoPaciente(s)).toEqual({
      OR: [{ pacienteId: "contaC" }, { consulta: { is: { pacienteSemContaId: "pscC" } } }],
    });
    const captador = { pacienteId: "tecC", pacienteSemContaId: "pscC" };
    expect(S.consultaDoPaciente(s, captador)).toBe(true);
    expect(S.idPacienteNaConsulta(s, captador)).toBe("tecC");
    expect((await S.usuarioDoPacienteNaConsulta(s, "cC2")).id).toBe("tecC");
    // Consulta da própria conta continua com o id da conta.
    expect((await S.usuarioDoPacienteNaConsulta(s, "cC1")).id).toBe("contaC");
  });

  test("consulta de outra pessoa nunca é dela", async () => {
    abrirPortal({ cpf: CPF_A, semContaId: "pscA" });
    const s = (await auth.getSessao())!;
    expect(S.consultaDoPaciente(s, { pacienteId: "outro", pacienteSemContaId: "pscOutro" })).toBe(false);
    expect(S.consultaDoPaciente(s, { pacienteId: "contaB", pacienteSemContaId: null })).toBe(false);
    expect((await S.usuarioDoPacienteNaConsulta(s, "cOutro")).id).toBe("tecA");
    expect(S.consultaDoPaciente(s, { pacienteId: "tecA", pacienteSemContaId: "pscA" })).toBe(true);
  });

  test("sessão normal (e-mail/senha) não ganha acesso pelo cadastro sem conta", async () => {
    const normal = { id: "contaC", nome: "Carlos", email: "", role: "PACIENTE" as const, precisaTrocarSenha: false };
    expect(S.consultaDoPaciente(normal, { pacienteId: "tecC", pacienteSemContaId: "pscC" })).toBe(false);
    expect(S.whereConsultasDoPaciente(normal)).toEqual({ pacienteId: "contaC" });
    expect(await S.vinculoCaptadorParaNovaConsulta(fakeDb as never, normal)).toEqual({});
  });
});

describe("bloqueio de papéis e sessões inválidas", () => {
  test("cookie do portal apontando para conta que virou MEDICO/CAPTADOR não abre sessão", async () => {
    for (const role of ["MEDICO", "CAPTADOR", "ADMIN", "CLINICA"]) {
      sessoesCpf = [];
      usuarios.find((u) => u.id === "contaB")!.role = role;
      abrirPortal({ cpf: CPF_B, contaId: "contaB" });
      expect(await auth.getSessao()).toBeNull();
    }
  });

  test("conta suspensa, sessão revogada, expirada ou cookie adulterado: sem sessão", async () => {
    usuarios.find((u) => u.id === "contaB")!.status = "suspenso";
    abrirPortal({ cpf: CPF_B, contaId: "contaB" });
    expect(await auth.getSessao()).toBeNull();
    jar.clear();
    sessoesCpf = [];
    abrirPortal({ cpf: CPF_A, semContaId: "pscA", revogada: true });
    expect(await auth.getSessao()).toBeNull();
    jar.clear();
    sessoesCpf = [];
    abrirPortal({ cpf: CPF_A, semContaId: "pscA", expirada: true });
    expect(await auth.getSessao()).toBeNull();
    jar.set("bion_paciente_portal", gerarTokenAcessoOpaco());
    expect(await auth.getSessao()).toBeNull();
  });

  test("sessão de conta normal continua igual e tem prioridade", async () => {
    sessoesLegado.push({ id: "tok", userId: "med1", expiresAt: new Date(Date.now() + 60_000) });
    jar.set("bion_sessao", "tok");
    abrirPortal({ cpf: CPF_A, semContaId: "pscA" });
    const s = await auth.getSessao();
    expect(s?.id).toBe("med1");
    expect(s?.role).toBe("MEDICO");
    expect(S.ehSessaoCpf(s)).toBe(false);
  });

  test("exigirPapel de médico/captador/admin recusa a sessão por CPF", async () => {
    abrirPortal({ cpf: CPF_A, semContaId: "pscA" });
    await expect(auth.exigirPapel("PACIENTE")).resolves.toMatchObject({ id: "tecA" });
    for (const papel of ["MEDICO", "CAPTADOR", "ADMIN", "CLINICA"] as const) {
      await expect(auth.exigirPapel(papel)).rejects.toMatchObject({ status: 403 });
    }
  });
});

describe("agendamento pelo paciente sem conta", () => {
  test("consulta nova fica ligada ao cadastro sem conta e à carteira vigente do captador", async () => {
    vinculos.push({ id: "v1", cpfHash: hashCpf(CPF_A), captadorId: "capP", status: "ativo", expiraEm: new Date(Date.now() + 86_400_000), reservadoEm: new Date() });
    abrirPortal({ cpf: CPF_A, semContaId: "pscA" });
    const s = (await auth.getSessao())!;
    expect(await S.vinculoCaptadorParaNovaConsulta(fakeDb as never, s)).toEqual({
      pacienteSemContaId: "pscA",
      captadorId: "capP",
      vinculoCaptadorId: "v1",
    });
    expect(S.pacienteSemContaDaSessao(s)).toBe("pscA");
  });

  test("vínculo ativo vencido não é reaproveitado; sem vínculo, só liga o cadastro sem conta", async () => {
    vinculos.push({ id: "v0", cpfHash: hashCpf(CPF_A), captadorId: "capP", status: "ativo", expiraEm: new Date(Date.now() - 1000), reservadoEm: new Date() });
    abrirPortal({ cpf: CPF_A, semContaId: "pscA" });
    const s = (await auth.getSessao())!;
    expect(await S.vinculoCaptadorParaNovaConsulta(fakeDb as never, s)).toEqual({ pacienteSemContaId: "pscA" });
  });

  test("conta do app sem cadastro de captador: nada muda no agendamento", async () => {
    abrirPortal({ cpf: CPF_B, contaId: "contaB" });
    const s = (await auth.getSessao())!;
    expect(await S.vinculoCaptadorParaNovaConsulta(fakeDb as never, s)).toEqual({});
    expect(S.pacienteSemContaDaSessao(s)).toBeNull();
  });

  test("sem consulta ainda: cria (uma vez) um usuário técnico marcado com o cadastro", async () => {
    consultas = [];
    abrirPortal({ cpf: CPF_A, semContaId: "pscA" });
    const s1 = (await auth.getSessao())!;
    const s2 = (await auth.getSessao())!;
    expect(s1.id).toBe(s2.id);
    const novo = usuarios.find((u) => u.id === s1.id)!;
    expect(novo.senhaHash).toBe("sem-conta:pscA");
    expect(String(novo.email).endsWith("@sem-login.bion.internal")).toBe(true);
  });
});

describe("logout e rotas", () => {
  test("logout do app revoga a sessão do portal e apaga o cookie", async () => {
    abrirPortal({ cpf: CPF_A, semContaId: "pscA" });
    await auth.destruirSessao();
    expect(jar.has("bion_paciente_portal")).toBe(false);
    expect(sessoesCpf[0].revogadaEm).toBeInstanceOf(Date);
    expect(await auth.getSessao()).toBeNull();
  });

  test("/entrar manda para /paciente e /meu-acesso redireciona para /paciente", () => {
    const aba = readFileSync("src/components/bion/acesso/AbaPaciente.tsx", "utf8");
    expect(aba).toContain("window.location.assign(ROTA_PAINEL_PACIENTE)");
    const antigo = readFileSync("src/app/meu-acesso/page.tsx", "utf8");
    expect(antigo).toContain("redirect(");
    expect(antigo).toContain("ROTA_PAINEL_PACIENTE");
  });

  test("migration User_role_check é idempotente e aceita CLINICA e CAPTADOR", () => {
    const sql = readFileSync("prisma/migrations/20261222120000_user_role_check_captador_clinica/migration.sql", "utf8");
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS "User_role_check"');
    expect(sql).toContain("CHECK (role IN ('PACIENTE', 'MEDICO', 'ADMIN', 'CLINICA', 'CAPTADOR'))");
  });
});
