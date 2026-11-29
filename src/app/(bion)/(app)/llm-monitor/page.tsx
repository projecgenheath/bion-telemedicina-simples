"use client";

import { Suspense } from "react";
import { TelaCarregando } from "@/components/bion/brand";
import { LlmModulo } from "@/components/bion/admin/llm/LlmModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Monitor LLM do admin no visual Torre BION (rota em SO_ADMIN em rotas.ts). */
export default function PaginaLlmMonitor() {
  return (
    <GuardaAdmin>
      <Suspense fallback={<TelaCarregando texto="Carregando." />}>
        <LlmModulo />
      </Suspense>
    </GuardaAdmin>
  );
}