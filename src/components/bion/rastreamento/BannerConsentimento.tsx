"use client";

/**
 * Banner de consentimento de medição de anúncios (LGPD).
 *
 * Aparece só nas páginas públicas medidas (início e consulta por vídeo), com
 * "Recusar" tão fácil quanto "Aceitar". A escolha fica no aparelho e pode ser
 * mudada em Privacidade. Nada de pixel é carregado antes do "sim".
 */

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { capturarOrigem, limparOrigem } from "@/lib/aquisicao/atribuicao";
import {
  assinarConsentimento,
  instantaneoConsentimento,
  salvarConsentimentoMarketing,
} from "@/lib/aquisicao/consentimento";

export function BannerConsentimento() {
  // No servidor e na hidratação o instantâneo é null (nada aparece); depois o
  // React lê o localStorage uma vez, sem setState dentro de efeito.
  const escolha = useSyncExternalStore(assinarConsentimento, instantaneoConsentimento, () => null);

  if (escolha !== null) return null;

  const aceitar = () => {
    salvarConsentimentoMarketing(true);
    // O primeiro toque é a página onde a pessoa aceitou; a URL ainda tem as
    // UTMs do anúncio.
    capturarOrigem(window.location.href, document.referrer);
  };

  const recusar = () => {
    salvarConsentimentoMarketing(false);
    limparOrigem();
  };

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-[60] p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:p-3 sm:pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
      role="region"
      aria-label="Consentimento de medição de anúncios"
    >
      <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-3 shadow-2xl sm:p-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <BarChart3 className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold leading-snug">
              Podemos medir nossos anúncios?
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Usamos a medição da Meta e do Google para saber o que traz pacientes para a BION. Nenhum
              dado de saúde, exame ou consulta é compartilhado, e não usamos isso para mostrar
              anúncios personalizados.{" "}
              <Link href="/politica-de-privacidade" className="font-semibold text-primary underline underline-offset-2">
                Saiba mais
              </Link>
            </p>
            <div className="mt-2 flex flex-wrap gap-2 sm:mt-3">
              <button
                type="button"
                onClick={aceitar}
                className="min-h-10 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground"
              >
                Aceitar
              </button>
              <button
                type="button"
                onClick={recusar}
                className="min-h-10 rounded-full border border-border px-5 text-sm font-bold text-foreground"
              >
                Recusar
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}