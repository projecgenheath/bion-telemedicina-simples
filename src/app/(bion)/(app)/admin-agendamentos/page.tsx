"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { AgendamentosModulo } from "@/components/bion/admin/agendamentos/AgendamentosModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Agendamentos do admin no visual Torre BION (rota em SO_ADMIN em rotas.ts). */
export default function PaginaAdminAgendamentos() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <AgendamentosModulo />
      </Suspense>
    </GuardaAdmin>
  );
}