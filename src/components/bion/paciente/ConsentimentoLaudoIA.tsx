"use client";

import { useRef } from "react";
import { ShieldAlert } from "lucide-react";
import { useFocoDialogo } from "./useFocoDialogo";
import { useArrastarFechar } from "./useArrastarFechar";

/**
 * Aviso de consentimento mostrado ANTES de cada envio de laudo à BION IA.
 * Só "Concordo e enviar" envia; "Cancelar" (ou ESC/fundo) descarta o arquivo.
 * O texto corresponde a VERSAO_CONSENTIMENTO_IA_EXAME
 * (lib/consentimento-ia-exame.ts): mudou o texto, troque a versão.
 */
export function ConsentimentoLaudoIA({
  nomeArquivo,
  onConcordar,
  onCancelar,
}: {
  nomeArquivo: string;
  onConcordar: () => void;
  onCancelar: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocoDialogo(true, onCancelar, ref);
  const painelRef = useRef<HTMLDivElement>(null);
  useArrastarFechar(painelRef, onCancelar);

  return (
    <div
      ref={ref}
      className="bpp-sheet-raiz bp2-sheet bp2-sheet-e5 bp2-v2 absolute inset-0 z-[90] flex items-end justify-center"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="titulo-consentimento-laudo"
      aria-describedby="texto-consentimento-laudo"
    >
      <button type="button" className="absolute inset-0 bpp-sheet-veu" aria-label="Cancelar envio" onClick={onCancelar} />
      <div ref={painelRef} className="bpp-animar bpp-sheet-painel relative w-full max-w-lg max-h-[92svh] overflow-y-auto rounded-t-3xl bpp-sheet border-t bpp-sheet-borda px-5 pt-3 pb-8 shadow-[0_-12px_40px_rgba(2,8,26,0.35)]">
        <div data-arrastar className="-mx-5 -mt-3 mb-1 px-5 pt-3 pb-3 touch-none"><div className="mx-auto h-1.5 w-12 rounded-full bpp-sheet-alca" aria-hidden /></div>
        <h2 data-arrastar id="titulo-consentimento-laudo" className="text-lg font-bold inline-flex items-center gap-2">
          <ShieldAlert className="w-5 h-5" aria-hidden /> Antes de enviar o laudo
        </h2>
        <p className="text-sm bpp-sheet-suave mt-1 break-all">Arquivo: {nomeArquivo}</p>

        <div id="texto-consentimento-laudo" className="mt-4 rounded-2xl border bpp-sheet-borda bpp-sheet-cartao p-4 text-sm bpp-sheet-suave space-y-2">
          <p>
            O conteúdo deste laudo, inclusive o seu nome impresso, será enviado à DeepSeek, pela Alibaba Cloud, em
            Singapura, que pode guardá-lo conforme os termos dela. Você pode recusar e anexar o exame direto à consulta.
          </p>
        </div>

        <div className="flex gap-2 mt-5">
          <button
            type="button"
            onClick={onCancelar}
            className="bion-toque flex-1 py-3 rounded-xl border bpp-sheet-borda text-sm font-semibold"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConcordar}
            className="bion-toque flex-1 py-3 rounded-xl bpp-sheet-primario text-sm font-bold"
          >
            Concordo e enviar
          </button>
        </div>
      </div>
    </div>
  );
}
