"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { MedicosModulo } from "@/components/bion/admin/medicos/MedicosModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Médicos do admin no visual Torre BION, com a validação real (rota em SO_ADMIN em rotas.ts). */
export default function PaginaAdminMedicos() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <MedicosModulo />
      </Suspense>
    </GuardaAdmin>
  );
}