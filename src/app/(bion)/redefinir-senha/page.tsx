"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useBion } from "@/lib/bion-store";
import { TelaCarregando } from "@/components/bion/brand";
import { TelaRedefinirSenha } from "@/components/bion/acesso/TelaRedefinirSenha";

/**
 * /redefinir-senha — destino do link de recuperação do e-mail (o
 * /auth/callback?tipo=recovery troca o código pela sessão e cai aqui).
 * Sem sessão (link expirado ou aberto direto), volta ao login com aviso.
 */
export default function PaginaRedefinirSenha() {
  const { autenticado, carregando } = useBion();
  const router = useRouter();

  useEffect(() => {
    if (!carregando && !autenticado) router.replace("/entrar?erro=redefinir-expirado");
  }, [carregando, autenticado, router]);

  if (carregando || !autenticado) return <TelaCarregando texto="Abrindo recuperação…" />;
  return <TelaRedefinirSenha />;
}
