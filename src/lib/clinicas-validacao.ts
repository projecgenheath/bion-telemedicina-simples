/**
 * Validação pura do cadastro de clínica parceira (POST /api/admin/clinicas).
 * Isomórfica e sem acesso a banco, para ser testada unitariamente e reusada
 * entre API e UI.
 */
import { validarCnpj } from "./cnpj";

export type ModoCobrancaClinica = "externa" | "stripe";
export type StatusClinica = "ativa" | "suspensa";
export type PapelUsuarioClinica = "gestor" | "recepcao";

export const MODOS_COBRANCA_CLINICA: readonly ModoCobrancaClinica[] = ["externa", "stripe"];

const EMAIL_SIMPLES = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type DadosCadastroClinicaValidados = {
  nome: string;
  cnpj: string; // 14 dígitos
  emailContato: string | null;
  telefoneContato: string | null;
  modoCobranca: ModoCobrancaClinica;
  gestorNome: string;
  gestorEmail: string;
};

export type ResultadoValidacaoClinica =
  | { ok: true; dados: DadosCadastroClinicaValidados }
  | { ok: false; erro: string; campo?: string };

function texto(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function validarCadastroClinica(bruto: unknown): ResultadoValidacaoClinica {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    return { ok: false, erro: "Corpo da requisição inválido." };
  }
  const b = bruto as Record<string, unknown>;

  const nome = texto(b.nome);
  if (nome.length < 2 || nome.length > 120) {
    return { ok: false, erro: "Informe o nome da clínica (entre 2 e 120 caracteres).", campo: "nome" };
  }

  const cnpjRes = validarCnpj(texto(b.cnpj));
  if (!cnpjRes.ok) {
    return { ok: false, erro: cnpjRes.erro, campo: "cnpj" };
  }

  const emailContatoBruto = texto(b.emailContato).toLowerCase();
  if (emailContatoBruto && (emailContatoBruto.length > 160 || !EMAIL_SIMPLES.test(emailContatoBruto))) {
    return { ok: false, erro: "E-mail de contato inválido.", campo: "emailContato" };
  }

  const telefoneContatoBruto = texto(b.telefoneContato);
  if (telefoneContatoBruto && telefoneContatoBruto.length > 30) {
    return { ok: false, erro: "Telefone de contato muito longo.", campo: "telefoneContato" };
  }

  const modoBruto = texto(b.modoCobranca) || "externa";
  if (modoBruto !== "externa" && modoBruto !== "stripe") {
    return { ok: false, erro: "Modo de cobrança inválido (use externa ou stripe).", campo: "modoCobranca" };
  }

  const gestorNome = texto(b.gestorNome);
  if (gestorNome.length < 2 || gestorNome.length > 120) {
    return { ok: false, erro: "Informe o nome do gestor responsável (entre 2 e 120 caracteres).", campo: "gestorNome" };
  }

  const gestorEmail = texto(b.gestorEmail).toLowerCase();
  if (!gestorEmail || gestorEmail.length > 160 || !EMAIL_SIMPLES.test(gestorEmail)) {
    return { ok: false, erro: "Informe um e-mail válido para o gestor da clínica.", campo: "gestorEmail" };
  }

  return {
    ok: true,
    dados: {
      nome,
      cnpj: cnpjRes.digitos,
      emailContato: emailContatoBruto || null,
      telefoneContato: telefoneContatoBruto || null,
      modoCobranca: modoBruto,
      gestorNome,
      gestorEmail,
    },
  };
}
