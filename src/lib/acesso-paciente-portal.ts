/**
 * Captadores (PR 6) — regras puras do portal do paciente por CPF + data de
 * nascimento (/entrar → /meu-acesso). Isomórfico, sem banco e sem segredo.
 * Trava de erros, janela de documentos e aceite são os MESMOS do link
 * (lib/acesso-paciente-link.ts).
 */
import { corteDocumentosRecentes, JANELA_DOCUMENTOS_RECENTES_DIAS, TIPOS_DOCUMENTO_LINK } from "./acesso-paciente-link";

/** Depois de entrar com CPF + nascimento, o paciente vai para o painel completo. */
export const ROTA_PAINEL_PACIENTE = "/paciente";
/** Tela antiga do portal: hoje só redireciona para /paciente (links antigos e volta do Stripe). */
export const ROTA_PORTAL = "/meu-acesso";
export const API_PORTAL = "/api/paciente-cpf";
/** Cookie httpOnly do portal. Separado do cookie do link: um acesso não derruba o outro. */
export const COOKIE_SESSAO_PORTAL = "bion_paciente_portal";

/** Mesma resposta (401) para CPF sem cadastro e para data de nascimento errada. */
export const ERRO_PORTAL_NEUTRO = "Não foi possível validar seus dados. Confira o CPF e a data de nascimento.";

/** Consultas mais antigas que isto não aparecem no portal (mesma janela dos documentos). */
export const JANELA_CONSULTAS_RECENTES_DIAS = JANELA_DOCUMENTOS_RECENTES_DIAS;

/** Só os 4 últimos dígitos: "***.***.*47-25". Vazio se não houver 4 dígitos. */
export function cpfMascarado(cpfOuUltimos4: string | null | undefined): string {
  const f = (cpfOuUltimos4 ?? "").replace(/\D/g, "").slice(-4);
  return f.length === 4 ? `***.***.*${f.slice(0, 2)}-${f.slice(2)}` : "";
}

/** De quem é a sessão: cadastro sem conta (captador), conta antiga do app, ou os dois. */
export type DonoPortal = { semContaId: string | null; contaId: string | null };

/** A consulta é desta pessoa? */
export function consultaDoDono(c: { pacienteId: string; pacienteSemContaId: string | null }, dono: DonoPortal): boolean {
  return (
    (!!dono.semContaId && c.pacienteSemContaId === dono.semContaId) || (!!dono.contaId && c.pacienteId === dono.contaId)
  );
}

/** Receita/atestado desta pessoa e dos últimos 90 dias. Fora disso, não sai. */
export function documentoLiberadoNoPortal(
  d: {
    tipo: string;
    pacienteId: string;
    createdAt: Date;
    consulta: { pacienteId: string; pacienteSemContaId: string | null } | null;
  },
  dono: DonoPortal,
  agora: Date = new Date(),
): boolean {
  const daConta = !!dono.contaId && d.pacienteId === dono.contaId;
  const semConta =
    !!dono.semContaId && d.consulta?.pacienteSemContaId === dono.semContaId && d.consulta.pacienteId === d.pacienteId;
  return (
    (daConta || semConta) &&
    (TIPOS_DOCUMENTO_LINK as readonly string[]).includes(d.tipo) &&
    d.createdAt.getTime() >= corteDocumentosRecentes(agora).getTime()
  );
}
