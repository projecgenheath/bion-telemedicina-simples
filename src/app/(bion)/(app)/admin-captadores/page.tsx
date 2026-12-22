"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { CaptadoresModulo } from "@/components/bion/admin/captadores/CaptadoresModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Gestão e aprovação de Captadores no painel Torre BION (exclusivo ADMIN — SO_ADMIN em rotas.ts). */
export default function PaginaAdminCaptadores() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <CaptadoresModulo />
      </Suspense>
    </GuardaAdmin>
  );
}
