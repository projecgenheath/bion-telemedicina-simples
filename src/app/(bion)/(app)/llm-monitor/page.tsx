"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * O Monitor LLM (BION IA) saiu da interface do admin (pedido do Alisson).
 * O endereço antigo /llm-monitor leva ao painel do admin.
 */
export default function PaginaLlmMonitor() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/painel");
  }, [router]);
  return null;
}
