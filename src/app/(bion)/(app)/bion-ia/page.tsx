"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useBion } from "@/lib/bion-store";
import { TelaCarregando } from "@/components/bion/brand";

/**
 * A BION IA saiu da interface do app (pedido do Alisson). O endereço antigo
 * /bion-ia não mostra mais o chat: leva cada papel para o seu início.
 */
export default function PaginaBionIA() {
  const router = useRouter();
  const { sessao, carregando, autenticado } = useBion();
  useEffect(() => {
    if (carregando || !autenticado) return;
    router.replace(sessao.role === "medico" ? "/medico" : sessao.role === "admin" ? "/painel" : "/paciente");
  }, [carregando, autenticado, sessao.role, router]);
  return <TelaCarregando texto="Abrindo…" />;
}
