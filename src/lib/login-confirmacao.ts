/** Supabase só devolve este erro quando a senha confere e o e-mail ainda não foi aberto. */
export function erroEhEmailNaoConfirmado(erro: { code?: string | null; message?: string | null } | null | undefined): boolean {
  const code = (erro?.code ?? "").toLowerCase();
  const msg = (erro?.message ?? "").toLowerCase();
  return code === "email_not_confirmed" || msg.includes("email not confirmed");
}
