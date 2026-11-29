"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { RepassesModulo } from "@/components/bion/admin/repasses/RepassesModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Repasses aos médicos (só admin; a rota também está em SO_ADMIN em rotas.ts). */
export default function PaginaAdminRepasses() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <RepassesModulo />
      </Suspense>
    </GuardaAdmin>
  );
}