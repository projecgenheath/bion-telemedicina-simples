"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useBion } from "@/lib/bion-store";
import { Login } from "@/components/bion/telas/Login";
import { TelaCarregando } from "@/components/bion/brand";
import { destinoDepoisDeEntrar } from "@/lib/agendar-publico";
import { voltarGuardado } from "@/lib/aquisicao/parametros-entrada";

function ConteudoEntrar() {
  const { autenticado, carregando, sessao } = useBion();
  const router = useRouter();
  // Parâmetros da URL lidos direto de useSearchParams (sem copiar para estado
  // dentro de efeito): voltar/cadastro já estão certos no primeiro render em
  // que a tela aparece, então o redirecionamento usa o destino correto.
  const q = useSearchParams();
  // `voltar` sai da URL antes do pixel (script no <head>) e fica no sessionStorage.
  const voltar = q.get("voltar") ?? voltarGuardado();
  const c = q.get("cadastro");
  const cadastro = c === "medico" ? "medico" : c === "1" || c === "paciente" ? "paciente" : null;

  useEffect(() => {
    if (carregando || !autenticado) return;
    router.replace(destinoDepoisDeEntrar(sessao.role, voltar));
  }, [carregando, autenticado, sessao.role, router, voltar]);

  if (carregando) return <TelaCarregando />;
  if (autenticado) return <TelaCarregando texto="Redirecionando..." />;
  // Agendar pelo perfil do médico exige conta; erro de login e ?acesso=conta também são da aba com e-mail.
  const aba = voltar || q.get("erro") || q.get("acesso") === "conta" ? "conta" : "paciente";
  return <Login cadastro={cadastro} voltar={voltar} abaInicial={aba} />;
}

export default function PaginaEntrar() {
  // useSearchParams exige limite de Suspense; o fallback é a mesma tela de
  // carregamento que aparecia antes de ler a URL.
  return (
    <Suspense fallback={<TelaCarregando />}>
      <ConteudoEntrar />
    </Suspense>
  );
}
