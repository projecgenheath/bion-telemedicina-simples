/**
 * Cadastro completo (dez/2026) — regras PURAS usadas no navegador e no
 * servidor (sem "server-only"): máscaras, listas e validação dos campos do
 * cadastro do paciente e do médico. O servidor é quem decide: a tela só
 * repete as mesmas regras para avisar antes de enviar.
 *
 * Testes: bun src/lib/cadastro/regras.teste.ts
 */
import { validarCpf, validarDataNascimento, validarTelefone, type ResultadoValidacao } from "@/lib/server/validar-perfil";
import { validarCnpj } from "@/lib/server/validar-perfil-medico";
import { idadeDeNascimento, isoParaDataNascimento } from "@/lib/idade";

export { validarCpf, validarTelefone };

export const UFS = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA",
  "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
] as const;
export type Uf = (typeof UFS)[number];
export function ehUf(v: unknown): v is Uf {
  return typeof v === "string" && (UFS as readonly string[]).includes(v);
}

/** Mesmas opções do perfil do paciente e do médico (CHECK do banco no médico). */
export const GENEROS_CADASTRO = ["Feminino", "Masculino", "Outro", "Prefiro não informar"] as const;

/**
 * Especialidades do cadastro do médico: as 5 que o agendamento do paciente
 * mostra hoje (src/components/bion/agendamento/constantes.tsx) primeiro;
 * "Outra" deixa o médico escrever a dele (o admin revisa na aprovação).
 */
export const ESPECIALIDADES_CADASTRO = [
  "Clínica Geral",
  "Cardiologia",
  "Dermatologia",
  "Pediatria",
  "Ortopedia",
] as const;
export const ESPECIALIDADE_OUTRA = "Outra";

export const IDADE_MINIMA_PACIENTE = 18;
export const IDADE_MINIMA_MEDICO = 18;

/* ---------------------------- máscaras ---------------------------- */

const soDigitos = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

export function mascaraCpf(v: string): string {
  const d = soDigitos(v, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** CNPJ numérico ou alfanumérico: "00.000.000/0000-00" (14 posições). */
export function mascaraCnpj(v: string): string {
  const c = v.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 14);
  if (c.length <= 2) return c;
  if (c.length <= 5) return `${c.slice(0, 2)}.${c.slice(2)}`;
  if (c.length <= 8) return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5)}`;
  if (c.length <= 12) return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8)}`;
  return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
}

export function mascaraTelefone(v: string): string {
  const d = soDigitos(v, 11);
  if (d.length === 0) return "";
  if (d.length <= 2) return `(${d}`;
  const ddd = d.slice(0, 2);
  const n = d.slice(2);
  // Celular (9 dígitos) 5+4; fixo (8 dígitos) 4+4.
  const corte = n.length > 8 ? 5 : 4;
  if (n.length <= corte) return `(${ddd}) ${n}`;
  return `(${ddd}) ${n.slice(0, corte)}-${n.slice(corte)}`;
}

export function mascaraCep(v: string): string {
  const d = soDigitos(v, 8);
  return d.length <= 5 ? d : `${d.slice(0, 5)}-${d.slice(5)}`;
}

export function mascaraNumero(v: string, max = 8): string {
  return soDigitos(v, max);
}

/* ---------------------------- validação ---------------------------- */

export type Falha = { ok: false; erro: string; campo: string };
const falha = (campo: string, erro: string): Falha => ({ ok: false, erro, campo });

const RE_CONTROLE = /[\u0000-\u001F\u007F]/g;
function textoLimpo(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(RE_CONTROLE, "").replace(/\s+/g, " ").trim();
  return s.length > max ? null : s;
}

export function validarNome(v: unknown): ResultadoValidacao<string> {
  const s = textoLimpo(v, 120);
  if (s === null) return falha("nome", "Nome deve ter no máximo 120 caracteres.");
  if (s.length < 3 || !s.includes(" ")) return falha("nome", "Informe seu nome completo (nome e sobrenome).");
  return { ok: true, valor: s };
}

export function validarEmail(v: unknown): ResultadoValidacao<string> {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!s || s.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return falha("email", "Informe um e-mail válido.");
  return { ok: true, valor: s };
}

/** CPF obrigatório (o validarCpf do perfil aceita "" para limpar). */
export function validarCpfObrigatorio(v: unknown): ResultadoValidacao<string> {
  const r = validarCpf(v);
  if (!r.ok) return { ok: false, erro: r.erro, campo: "cpf" };
  if (!r.valor) return falha("cpf", "Informe seu CPF.");
  return r;
}

/**
 * CNPJ obrigatório no cadastro do médico. Reusa o validador do perfil
 * (numérico ou alfanumérico) e grava os 14 caracteres normalizados.
 * "" no perfil limpa o campo; aqui o vazio é erro.
 */
export function validarCnpjObrigatorio(v: unknown): ResultadoValidacao<string> {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) {
    return falha("cnpj", "Informe o CNPJ.");
  }
  const r = validarCnpj(v);
  if (!r.ok) return { ok: false, erro: r.erro, campo: "cnpj" };
  if (!r.valor) return falha("cnpj", "Informe o CNPJ.");
  return r;
}

export function validarTelefoneObrigatorio(v: unknown): ResultadoValidacao<string> {
  const r = validarTelefone(v);
  if (!r.ok) return { ok: false, erro: r.erro, campo: "telefone" };
  if (!r.valor) return falha("telefone", "Informe seu telefone com DDD.");
  return r;
}

/** Data "AAAA-MM-DD" obrigatória, com idade mínima (18 anos por padrão). */
export function validarNascimentoObrigatorio(
  v: unknown,
  idadeMinima: number,
  agora: Date = new Date(),
): ResultadoValidacao<Date> {
  if (v === null || v === undefined || v === "") return falha("dataNascimento", "Informe sua data de nascimento.");
  const r = validarDataNascimento(v, agora);
  if (!r.ok) return { ok: false, erro: r.erro, campo: "dataNascimento" };
  if (!r.valor) return falha("dataNascimento", "Informe sua data de nascimento.");
  if (r.valor.idade < idadeMinima) {
    return falha(
      "dataNascimento",
      idadeMinima === 18
        ? "O cadastro é para maiores de 18 anos. Menores são atendidos com o responsável, pela conta dele."
        : `É preciso ter pelo menos ${idadeMinima} anos.`,
    );
  }
  return { ok: true, valor: r.valor.data };
}

export function validarGenero(v: unknown): ResultadoValidacao<(typeof GENEROS_CADASTRO)[number]> {
  if (typeof v === "string" && (GENEROS_CADASTRO as readonly string[]).includes(v)) {
    return { ok: true, valor: v as (typeof GENEROS_CADASTRO)[number] };
  }
  return falha("genero", "Escolha uma opção de sexo.");
}

export type Endereco = {
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
};

export const ENDERECO_VAZIO: Endereco = { cep: "", logradouro: "", numero: "", complemento: "", bairro: "", cidade: "", uf: "" };

/** Endereço completo (complemento opcional). Número aceita "S/N". */
export function validarEndereco(v: unknown): ResultadoValidacao<Endereco> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return falha("cep", "Informe seu endereço.");
  const e = v as Record<string, unknown>;
  const cepDig = typeof e.cep === "string" ? e.cep.replace(/\D/g, "") : "";
  if (cepDig.length !== 8 || /^0{8}$/.test(cepDig)) return falha("cep", "CEP inválido. Use 8 números, ex.: 74000-000.");
  const logradouro = textoLimpo(e.logradouro, 160);
  if (!logradouro || logradouro.length < 3) return falha("logradouro", "Informe a rua (logradouro).");
  const numero = textoLimpo(e.numero, 12);
  if (!numero || !/^(\d{1,6}[A-Za-z]?|s\/?n)$/i.test(numero)) return falha("numero", "Informe o número (ou S/N).");
  const complemento = textoLimpo(e.complemento ?? "", 80);
  if (complemento === null) return falha("complemento", "Complemento deve ter no máximo 80 caracteres.");
  const bairro = textoLimpo(e.bairro, 80);
  if (!bairro || bairro.length < 2) return falha("bairro", "Informe o bairro.");
  const cidade = textoLimpo(e.cidade, 80);
  if (!cidade || cidade.length < 2) return falha("cidade", "Informe a cidade.");
  const uf = typeof e.uf === "string" ? e.uf.trim().toUpperCase() : "";
  if (!ehUf(uf)) return falha("uf", "Escolha a UF.");
  return {
    ok: true,
    valor: {
      cep: `${cepDig.slice(0, 5)}-${cepDig.slice(5)}`,
      logradouro,
      numero: /^s\/?n$/i.test(numero) ? "S/N" : numero.toUpperCase(),
      complemento,
      bairro,
      cidade,
      uf,
    },
  };
}

/** CRM: número (1 a 8 dígitos) + UF. Grava "CRM 12345 GO" (mesmo formato do admin). */
export function validarCrm(numero: unknown, uf: unknown): ResultadoValidacao<{ crm: string; numero: string; uf: Uf }> {
  const n = typeof numero === "string" ? numero.replace(/\D/g, "").replace(/^0+(?=\d)/, "") : "";
  if (!n || n.length > 8 || /^0+$/.test(n)) return falha("crmNumero", "Informe o número do CRM.");
  const u = typeof uf === "string" ? uf.trim().toUpperCase() : "";
  if (!ehUf(u)) return falha("crmUf", "Escolha a UF do CRM.");
  return { ok: true, valor: { crm: `CRM ${n} ${u}`, numero: n, uf: u } };
}

/** Chave de comparação "12345/GO" para achar CRM repetido em formatos diferentes. */
export function chaveCrm(crm: string | null | undefined): string | null {
  const t = (crm ?? "").toUpperCase().replace(/^\s*CRM\b/, " ");
  const n = (t.match(/\d[\d.]*/)?.[0] ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const u = (t.match(/\b[A-Z]{2}\b/g) ?? []).find((x) => ehUf(x));
  return n && u ? `${n}/${u}` : null;
}

export function validarRqe(v: unknown): ResultadoValidacao<string> {
  if (v === undefined || v === null || v === "") return { ok: true, valor: "" };
  const d = typeof v === "string" ? v.replace(/\D/g, "") : "";
  if (!d || d.length > 8) return falha("rqe", "RQE inválido. Use só números (ou deixe em branco).");
  return { ok: true, valor: d };
}

export function validarEspecialidade(v: unknown, outra: unknown): ResultadoValidacao<string> {
  if (typeof v === "string" && (ESPECIALIDADES_CADASTRO as readonly string[]).includes(v)) return { ok: true, valor: v };
  if (v === ESPECIALIDADE_OUTRA) {
    const s = textoLimpo(outra, 60);
    if (!s || s.length < 4) return falha("especialidadeOutra", "Escreva qual é a sua especialidade.");
    return { ok: true, valor: s };
  }
  return falha("especialidade", "Escolha sua especialidade.");
}

/* --------------------- corpo completo de cada cadastro --------------------- */

export type DadosCadastroPaciente = {
  cpf: string;
  dataNascimento: Date;
  idade: number;
  genero: string;
  telefone: string;
  endereco: Endereco;
  convenio: string;
  alergias: string; // JSON string[]
};

function primeiraFalha<T>(...rs: ResultadoValidacao<unknown>[]): Falha | null {
  for (const r of rs) if (!r.ok) return { ok: false, erro: r.erro, campo: r.campo ?? "" };
  return null;
}

/** Dados pessoais + endereço do paciente (sem nome/e-mail/senha). */
export function validarDadosPaciente(
  b: Record<string, unknown>,
  agora: Date = new Date(),
): { ok: true; valor: DadosCadastroPaciente } | Falha {
  const cpf = validarCpfObrigatorio(b.cpf);
  const nasc = validarNascimentoObrigatorio(b.dataNascimento, IDADE_MINIMA_PACIENTE, agora);
  const genero = validarGenero(b.genero);
  const tel = validarTelefoneObrigatorio(b.telefone);
  const end = validarEndereco(b.endereco);
  const f = primeiraFalha(cpf, nasc, genero, tel, end);
  if (f) return f;
  const convenioTxt = textoLimpo(b.convenio ?? "", 80);
  if (convenioTxt === null) return falha("convenio", "Convênio deve ter no máximo 80 caracteres.");
  const alergiasTxt = textoLimpo(b.alergias ?? "", 300);
  if (alergiasTxt === null) return falha("alergias", "Alergias: no máximo 300 caracteres.");
  const vistos = new Set<string>();
  const alergias = alergiasTxt
    .split(/[,;]/)
    .map((a) => a.trim().slice(0, 120))
    .filter((a) => {
      const k = a.toLocaleLowerCase("pt-BR");
      if (!a || vistos.has(k)) return false;
      vistos.add(k);
      return true;
    })
    .slice(0, 20);
  const dataIso = typeof b.dataNascimento === "string" ? b.dataNascimento.trim() : "";
  return {
    ok: true,
    valor: {
      cpf: (cpf as { valor: string }).valor,
      dataNascimento: (nasc as { valor: Date }).valor,
      idade: idadeDeNascimento(dataIso, agora) ?? 0,
      genero: (genero as { valor: string }).valor,
      telefone: (tel as { valor: string }).valor,
      endereco: (end as { valor: Endereco }).valor,
      convenio: convenioTxt || "Particular",
      alergias: JSON.stringify(alergias),
    },
  };
}

export type DadosCadastroMedico = {
  /** 14 caracteres normalizados, o mesmo formato de PerfilMedico.cnpj; "" se o médico usou CPF. */
  cnpj: string;
  /** CPF formatado "000.000.000-00" (mesmo formato do paciente); "" se o médico usou CNPJ. */
  cpf: string;
  dataNascimento: Date;
  genero: string;
  telefone: string;
  crm: string;
  crmUf: Uf;
  especialidade: string;
  rqe: string;
};

/**
 * Dados profissionais e pessoais do médico (sem nome/e-mail/senha).
 * O documento é o CPF ou o CNPJ: o que vier preenchido. Se ambos vierem,
 * o CNPJ tem prioridade (pessoa jurídica). Ao menos um é obrigatório.
 */
export function validarDadosMedico(
  b: Record<string, unknown>,
  agora: Date = new Date(),
): { ok: true; valor: DadosCadastroMedico } | Falha {
  const cnpjBruto = typeof b.cnpj === "string" ? b.cnpj.trim() : "";
  const cpfBruto = typeof b.cpf === "string" ? b.cpf.trim() : "";
  const usouCnpj = cnpjBruto !== "";
  const doc = usouCnpj
    ? validarCnpjObrigatorio(b.cnpj)
    : cpfBruto
      ? validarCpfObrigatorio(b.cpf)
      : falha("cpf", "Informe o CPF ou o CNPJ.");
  const nasc = validarNascimentoObrigatorio(b.dataNascimento, IDADE_MINIMA_MEDICO, agora);
  const genero = validarGenero(b.genero);
  const tel = validarTelefoneObrigatorio(b.telefone);
  const crm = validarCrm(b.crmNumero, b.crmUf);
  const esp = validarEspecialidade(b.especialidade, b.especialidadeOutra);
  const rqe = validarRqe(b.rqe);
  const f = primeiraFalha(doc, nasc, genero, tel, crm, esp, rqe);
  if (f) return f;
  const c = (crm as { valor: { crm: string; uf: Uf } }).valor;
  const documento = (doc as { valor: string }).valor;
  return {
    ok: true,
    valor: {
      cnpj: usouCnpj ? documento : "",
      cpf: usouCnpj ? "" : documento,
      dataNascimento: (nasc as { valor: Date }).valor,
      genero: (genero as { valor: string }).valor,
      telefone: (tel as { valor: string }).valor,
      crm: c.crm,
      crmUf: c.uf,
      especialidade: (esp as { valor: string }).valor,
      rqe: (rqe as { valor: string }).valor,
    },
  };
}

/* ------------------------------ ViaCEP ------------------------------ */

/** Resposta da ViaCEP já no formato do formulário (null = CEP não encontrado). */
export function enderecoDaViaCep(json: unknown): Omit<Endereco, "numero" | "complemento"> | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  if (j.erro) return null;
  const cep = typeof j.cep === "string" ? j.cep : "";
  if (cep.replace(/\D/g, "").length !== 8) return null;
  const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  const uf = s(j.uf).toUpperCase();
  return {
    cep: mascaraCep(cep),
    logradouro: s(j.logradouro),
    bairro: s(j.bairro),
    cidade: s(j.localidade),
    uf: ehUf(uf) ? uf : "",
  };
}

export { isoParaDataNascimento };
