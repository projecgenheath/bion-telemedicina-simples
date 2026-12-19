"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { ClinicasModulo } from "@/components/bion/admin/clinicas/ClinicasModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Clínicas parceiras B2B no painel Torre BION (exclusivo ADMIN — SO_ADMIN em rotas.ts). */
export default function PaginaAdminClinicas() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <ClinicasModulo />
      </Suspense>
    </GuardaAdmin>
  );
}
