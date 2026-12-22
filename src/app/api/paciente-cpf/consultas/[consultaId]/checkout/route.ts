import { NextResponse, type NextRequest } from "next/server";
import { ROTA_PORTAL } from "@/lib/acesso-paciente-portal";
import { exigirAceiteDoLink } from "@/lib/server/acesso-paciente-link";
import { exigirConsultaDoPortal, rotaDoPortal } from "@/lib/server/acesso-paciente-portal";
import { abrirCheckoutHospedado } from "@/lib/server/checkout-paciente-link";
import { limitarAsync, resposta429 } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

/** POST /api/paciente-cpf/consultas/[consultaId]/checkout → { url } da página do Stripe. O valor vem sempre do banco. */
export const POST = rotaDoPortal<NextRequest, { consultaId: string }>(async (req, { consultaId }) => {
  const s = await exigirConsultaDoPortal(consultaId);
  if (s.consulta.cobranca === "externa") {
    return NextResponse.json({ erro: "O pagamento desta consulta é feito com quem agendou." }, { status: 409 });
  }
  await exigirAceiteDoLink(s);
  const limite = await limitarAsync(`paciente-cpf-checkout:${consultaId}`, 10, 60_000);
  if (!limite.permitido) return resposta429(limite.restanteSeg);
  const volta = (resultado: string) => `${ROTA_PORTAL}?pagamento=${resultado}&consulta=${encodeURIComponent(consultaId)}`;
  return abrirCheckoutHospedado(req, s, {
    voltas: { sucesso: volta("sucesso"), cancelado: volta("cancelado") },
    chave: `portal-${consultaId}`,
    origem: "portal do paciente",
  });
});
