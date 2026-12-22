import type { Metadata } from "next";
import { AcessoPacienteLink } from "@/components/bion/acesso-paciente/AcessoPacienteLink";
import { chaveSiteTurnstile, turnstileFaltando } from "@/lib/server/turnstile";

export const dynamic = "force-dynamic";

/** Título genérico de propósito: a prévia do link em mensagens não pode revelar a consulta. */
export const metadata: Metadata = {
  title: "Acesso à consulta | BION",
  description: "Acesso seguro à sua teleconsulta.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
  openGraph: { title: "Acesso à consulta | BION", description: "Acesso seguro à sua teleconsulta." },
};

/**
 * Link/QR Code do paciente sem conta. A página não consulta o banco nem diz se
 * o link existe: tudo passa por POST /api/c/<token>/validar.
 */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <AcessoPacienteLink token={token} chaveTurnstile={chaveSiteTurnstile()} indisponivel={turnstileFaltando()} />
  );
}
