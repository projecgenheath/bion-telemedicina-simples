"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { PacientesModulo } from "@/components/bion/admin/pacientes/PacientesModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Pacientes do admin no visual Torre BION (rota em SO_ADMIN em rotas.ts). */
export default function PaginaAdminPacientes() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <PacientesModulo />
      </Suspense>
    </GuardaAdmin>
  );
}