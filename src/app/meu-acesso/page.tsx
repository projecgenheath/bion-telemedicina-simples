import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ROTA_PAINEL_PACIENTE } from "@/lib/acesso-paciente-portal";

export const metadata: Metadata = {
  title: "Meu acesso | BION",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

/**
 * Endereço antigo do portal por CPF + data de nascimento. O paciente agora usa o
 * painel completo (/paciente), com a mesma sessão do cookie httpOnly do portal.
 * Sem sessão válida, /paciente manda para /entrar. A query (volta do pagamento
 * do Stripe, ?pagamento=...) segue junto.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(v) ? v : v === undefined ? [] : [v]) q.append(k, item);
  }
  const busca = q.toString();
  redirect(busca ? `${ROTA_PAINEL_PACIENTE}?${busca}` : ROTA_PAINEL_PACIENTE);
}
