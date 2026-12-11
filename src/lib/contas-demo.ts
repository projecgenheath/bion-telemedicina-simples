/* ------------------------------------------------------------------ */
/* Contas de demonstração (regras puras)                               */
/* Testes: bun test ./src/lib/contas-demo.teste.ts                     */
/* ------------------------------------------------------------------ */

/**
 * Contas criadas só para testar/apresentar o app (médico, paciente e admin).
 * Elas continuam podendo entrar e usar o app, mas NÃO aparecem em listas de
 * outras pessoas: diretório de médicos, sugestões da BION IA, agenda pública,
 * listas do admin e contagens. O que é do app do paciente começa por "demo".
 */
export const IDS_DEMO: string[] = [
  "demomedico000000000000001",
  "demopaciente0000000000001",
  "demoadmin0000000000000001",
];

export const EMAILS_DEMO: string[] = [
  "medico.demo@bion.app",
  "paciente.demo@bion.app",
  "admin.demo@bion.app",
];

/** É uma conta de demonstração? Aceita id ou e-mail, sem diferenciar maiúsculas. */
export function ehContaDemo(idOuEmail: string | null | undefined): boolean {
  const v = (idOuEmail ?? "").trim().toLowerCase();
  if (!v) return false;
  return IDS_DEMO.includes(v) || EMAILS_DEMO.includes(v);
}

/**
 * Filtro Prisma para esconder as contas demo de uma lista de usuários (ou de
 * perfis, pelo `userId`). Use só para quem NÃO é demo — a própria conta demo
 * precisa se ver para o fluxo de apresentação funcionar.
 */
export function foraDemo(): { id: { notIn: string[] } } {
  return { id: { notIn: [...IDS_DEMO] } };
}