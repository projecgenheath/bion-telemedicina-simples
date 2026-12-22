import type { Metadata } from "next";
import { PortalPaciente } from "@/components/bion/acesso-paciente/PortalPaciente";

export const metadata: Metadata = {
  title: "Meu acesso | BION",
  description: "Acesso às suas consultas.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

/**
 * Portal do paciente por CPF + data de nascimento. A página não consulta nada:
 * os dados vêm de /api/paciente-cpf/me, que exige o cookie httpOnly do portal.
 */
export default function Page() {
  return <PortalPaciente />;
}
