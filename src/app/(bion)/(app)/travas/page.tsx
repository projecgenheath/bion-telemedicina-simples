"use client";

import { TravasModulo } from "@/components/bion/admin/travas/TravasModulo";
import { GuardaAdmin } from "@/components/bion/admin/ui/GuardaAdmin";

/** Travas e tarefas do admin, só leitura (rota em SO_ADMIN em rotas.ts). */
export default function PaginaTravas() {
  return (
    <GuardaAdmin>
      <TravasModulo />
    </GuardaAdmin>
  );
}