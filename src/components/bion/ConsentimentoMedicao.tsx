"use client";

/**
 * Preferência de medição de anúncios na tela de Privacidade.
 *
 * - vale neste aparelho na hora (pixel para de carregar);
 * - avisa o servidor para a API de Conversões parar de mandar compras.
 */

import { useSyncExternalStore, useState } from "react";
import { BarChart3 } from "lucide-react";
import { toast } from "sonner";
import {
  VERSAO_CONSENTIMENTO,
  assinarConsentimento,
  instantaneoConsentimento,
  salvarConsentimentoMarketing,
} from "@/lib/aquisicao/consentimento";
import { capturarOrigem, lerOrigem, origemParaCorpo } from "@/lib/aquisicao/atribuicao";

export function ConsentimentoMedicao() {
  const escolha = useSyncExternalStore(assinarConsentimento, instantaneoConsentimento, () => null);
  const aceito: boolean | null = escolha === null ? null : escolha === "aceito";
  const [salvando, setSalvando] = useState(false);

  const alternar = async () => {
    if (aceito === null || salvando) return;
    const novo = !aceito;
    setSalvando(true);
    try {
      if (novo) capturarOrigem(window.location.href, document.referrer);
      salvarConsentimentoMarketing(novo);
      const r = await fetch("/api/paciente/consentimento-marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aceito: novo,
          versao: VERSAO_CONSENTIMENTO,
          ...(novo ? { origem: origemParaCorpo(lerOrigem()) } : {}),
        }),
      });
      if (!r.ok) throw new Error(String(r.status));
      toast.success(
        novo
          ? "Pronto. A BION pode medir anúncios neste aparelho, sem dado de saúde."
          : "Pronto. A BION não mede mais anúncios neste aparelho.",
      );
    } catch {
      // A escolha local já vale (o pixel para na hora); só a compra enviada
      // pelo servidor fica pendente até a próxima tentativa.
      toast.error(
        novo
          ? "Ativado neste aparelho, mas não foi possível avisar o servidor agora. Tente de novo em instantes."
          : "Desativado neste aparelho, mas não foi possível avisar o servidor agora. Tente de novo em instantes.",
      );
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="bg-card border rounded-3xl p-6 space-y-3" aria-labelledby="titulo-medicao">
      <h2 id="titulo-medicao" className="font-bold flex items-center gap-2">
        <BarChart3 className="w-4 h-4 text-primary" /> Medição de anúncios
      </h2>
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Medir nossos anúncios (Meta e Google) para saber o que traz pacientes. Nunca inclui dado de
          saúde, exame ou consulta.
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={aceito === true}
          aria-labelledby="titulo-medicao"
          disabled={aceito === null || salvando}
          onClick={() => void alternar()}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-50 ${aceito ? "bg-primary" : "bg-muted-foreground/30"}`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${aceito ? "translate-x-6" : "translate-x-1"}`} />
        </button>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {aceito === null
          ? "Carregando…"
          : aceito
            ? "Ativada neste aparelho. Você pode desligar quando quiser."
            : "Desativada. Nenhum pixel ou tag de anúncio carrega nas páginas públicas deste aparelho."}
      </p>
      <p className="text-xs text-muted-foreground">
        A medição nunca roda nas telas de saúde (consulta, triagem, prontuário, exames, receitas,
        BION IA, lembretes e mensagens). Veja a{" "}
        <a href="/politica-de-privacidade" className="font-semibold text-primary underline underline-offset-2">
          Política de Cookies
        </a>
        .
      </p>
    </section>
  );
}