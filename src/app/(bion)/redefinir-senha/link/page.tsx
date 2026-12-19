import type { Metadata } from "next";
import { tokenHashValido } from "@/lib/cadastro/link-redefinicao";
import { TelaLinkRedefinicao } from "@/components/bion/acesso/TelaLinkRedefinicao";

export const metadata: Metadata = {
  title: "Criar nova senha · BION",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * /redefinir-senha/link?token_hash=…&tipo=recovery — destino do link do
 * e-mail de redefinição enviado pelo app.
 *
 * Abrir esta página NÃO usa o token: só mostra o botão "Continuar". O token
 * só é conferido quando a pessoa toca no botão (POST em
 * /api/auth/redefinir-senha/abrir). Assim, leitores automáticos de link
 * (antivírus de e-mail, pré-visualização) não gastam o link de uso único.
 */
export default async function PaginaLinkRedefinicao({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const tokenHash = typeof sp.token_hash === "string" ? sp.token_hash : "";
  return <TelaLinkRedefinicao tokenHash={tokenHashValido(tokenHash) ? tokenHash : null} />;
}
