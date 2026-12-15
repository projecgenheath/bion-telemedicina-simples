"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, HeartPulse, Stethoscope } from "lucide-react";
import { TelaCarregando } from "@/components/bion/brand";
import { FormularioCadastro } from "@/components/bion/acesso/FormularioCadastro";
import { BotaoPrincipal, Etiqueta, MolduraAcesso } from "@/components/bion/acesso/ui";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { PerfilCadastro } from "@/lib/cadastro/google";
import { perfilGuardado, voltarGuardado } from "@/lib/aquisicao/parametros-entrada";

type Estado =
  | { tipo: "carregando" }
  | { tipo: "sem-login" }
  | { tipo: "pronto"; nome: string; email: string };

/**
 * /entrar/completar — primeira vez com Google: o /auth/callback já abriu a
 * sessão, mas a conta BION só nasce quando a pessoa completa o cadastro
 * (CPF, telefone, endereço ou CRM…) e aceita os termos.
 */
export default function PaginaCompletarCadastro() {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [perfil, setPerfil] = useState<PerfilCadastro | null>(null);
  const [voltar, setVoltar] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    // `perfil` e `voltar` saem da URL antes do pixel (script no <head>).
    const p = q.get("perfil") ?? perfilGuardado();
    fetch("/api/auth/completar-cadastro")
      .then(async (r) => {
        if (p === "paciente" || p === "medico") setPerfil(p);
        setVoltar(q.get("voltar") ?? voltarGuardado());
        const j = (await r.json().catch(() => null)) as { jaCadastrado?: boolean; nome?: string; email?: string } | null;
        if (!r.ok || !j?.email) return setEstado({ tipo: "sem-login" });
        // Conta já existe (ex.: voltou nesta tela depois de concluir): segue para o app.
        if (j.jaCadastrado) return window.location.replace("/entrar");
        setEstado({ tipo: "pronto", nome: j.nome ?? "", email: j.email });
      })
      .catch(() => setEstado({ tipo: "sem-login" }));
  }, []);

  /** Desistiu: encerra a sessão do Google (sem conta BION) e volta ao login. */
  const sair = async () => {
    try {
      await createSupabaseBrowserClient().auth.signOut();
    } catch {
      /* sem sessão: segue */
    }
    router.replace("/entrar");
  };

  if (estado.tipo === "carregando") return <TelaCarregando texto="Carregando…" />;
  if (estado.tipo === "sem-login") {
    return (
      <MolduraAcesso onVoltar={() => router.replace("/entrar")}>
        <div className="mt-6 space-y-4">
          <h1 className="bac-titulo">
            Sessão <b>expirada</b>
          </h1>
          <p className="bac-sub">Entre de novo com o Google para terminar o cadastro.</p>
          <BotaoPrincipal type="button" onClick={() => router.replace("/entrar")}>
            Voltar para o login
          </BotaoPrincipal>
        </div>
      </MolduraAcesso>
    );
  }
  if (!perfil) {
    return (
      <MolduraAcesso onVoltar={sair} rotuloVoltar="Cancelar e voltar ao login">
        <div className="mt-2 space-y-5">
          <div className="space-y-3">
            <Etiqueta>Primeiro acesso com Google</Etiqueta>
            <h1 className="bac-titulo">
              Como você vai <b>usar a BION?</b>
            </h1>
            <p className="bac-sub">
              Olá{estado.nome ? `, ${estado.nome.split(" ")[0]}` : ""}! Falta pouco: escolha o tipo de conta para completar o
              cadastro.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="bac-escolha bac-escolha-azul" onClick={() => setPerfil("paciente")}>
              <span className="bac-escolha-seta" aria-hidden>
                <ArrowUpRight className="h-4 w-4" />
              </span>
              <HeartPulse className="h-6 w-6" aria-hidden />
              <span className="space-y-1">
                <span className="bac-escolha-titulo block">Sou paciente</span>
                <span className="bac-escolha-texto block">Quero me consultar</span>
              </span>
            </button>
            <button type="button" className="bac-escolha bac-escolha-lavanda" onClick={() => setPerfil("medico")}>
              <span className="bac-escolha-seta" aria-hidden>
                <ArrowUpRight className="h-4 w-4" />
              </span>
              <Stethoscope className="h-6 w-6" aria-hidden />
              <span className="space-y-1">
                <span className="bac-escolha-titulo block">Sou médico</span>
                <span className="bac-escolha-texto block">Quero atender</span>
              </span>
            </button>
          </div>
        </div>
      </MolduraAcesso>
    );
  }
  return (
    <FormularioCadastro
      key={perfil}
      perfil={perfil}
      voltar={voltar}
      google={{ nome: estado.nome, email: estado.email }}
      onSair={sair}
    />
  );
}
