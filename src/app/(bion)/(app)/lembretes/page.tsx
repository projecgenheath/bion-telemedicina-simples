"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useBion } from "@/lib/bion-store";
import { Lembretes } from "@/components/bion/telas/Lembretes";

/**
 * Lembretes de saúde são do paciente: POST/PATCH/DELETE em /api/lembretes
 * exigem papel PACIENTE. O admin não tem esse recurso — a URL antiga (menu e
 * favoritos) leva de volta ao painel em vez de abrir um formulário que
 * sempre falha com 403.
 */
export default function PaginaLembretes() {
  const { sessao, carregando } = useBion();
  const router = useRouter();
  const admin = sessao.role === "admin";
  useEffect(() => {
    if (admin) router.replace("/painel");
  }, [admin, router]);
  if (carregando || admin) return null;
  return <Lembretes />;
}