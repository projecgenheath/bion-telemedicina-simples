"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { RelatoriosModulo } from "@/components/bion/admin/relatorios/RelatoriosModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Relatórios do admin no visual Torre BION (rota em SO_ADMIN em rotas.ts). */
export default function PaginaRelatorios() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <RelatoriosModulo />
      </Suspense>
    </GuardaAdmin>
  );
}