"use client";

import type { ReactNode } from "react";
import { useBion } from "@/lib/bion-store";
import { TelaCarregando } from "@/components/bion/brand";

/**
 * Porta única das telas do admin. O layout já redireciona quem não é admin,
 * mas o redirect é um useEffect: sem esta guarda o módulo monta antes e
 * dispara as APIs (que respondem 403), causando flash de tela e mensagens
 * de erro. Aqui o módulo só monta para admin, e todo mundo vê a mesma
 * mensagem explícita em vez de `return null` (tela branca).
 */
export function GuardaAdmin({
  children,
  carregandoTexto = "Carregando.",
}: {
  children: ReactNode;
  carregandoTexto?: string;
}) {
  const { sessao, carregando } = useBion();
  if (carregando) return <TelaCarregando texto={carregandoTexto} />;
  if (sessao.role !== "admin") {
    return (
      <div className="mx-auto max-w-md p-6 text-center space-y-2">
        <h1 className="text-xl font-black">Sem acesso</h1>
        <p className="text-sm text-muted-foreground">
          Esta área é exclusiva de administradores. Você será redirecionado.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}