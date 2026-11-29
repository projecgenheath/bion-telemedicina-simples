"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { AuditoriaModulo } from "@/components/bion/admin/auditoria/AuditoriaModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Auditoria do admin no visual Torre BION (rota em SO_ADMIN em rotas.ts). */
export default function PaginaAuditoria() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <AuditoriaModulo />
      </Suspense>
    </GuardaAdmin>
  );
}