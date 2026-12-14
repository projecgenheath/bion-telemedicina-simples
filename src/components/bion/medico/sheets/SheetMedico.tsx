"use client";

import { useRef } from "react";
import { X } from "lucide-react";
import { useArrastarFechar } from "@/components/bion/paciente/useArrastarFechar";
import { ModalBion } from "@/components/bion/ModalBion";
import { poppins } from "../inicio/fonte-medico";
// A sala (/consulta) não monta o MedicoApp, então este arquivo é o que
// leva o fundo opaco da folha. Sem ele, a emissão fica transparente e o
// texto da evolução aparece por baixo.
import "../medico.css";

/**
 * Bottom sheet do app do médico (Radix via ModalBion: foco preso, ESC,
 * devolução de foco). No desktop vira um cartão centralizado com a mesma
 * largura da moldura do app (430 px).
 */
export function SheetMedico({
  aberto,
  onFechar,
  titulo,
  subtitulo,
  largura = "md:max-w-[430px]",
  className = "",
  foraFecha,
  children,
  podeFecharArrastando,
  acima = false,
}: {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  subtitulo?: string;
  /** Largura no computador (padrão: a da moldura do app, 430 px). */
  largura?: string;
  /** Classes extras na folha (ex.: fundo cinza com cartões brancos). */
  className?: string;
  /** Fecha ao tocar fora (padrão do ModalBion: sim). Formulários longos passam false. */
  foraFecha?: boolean;
  children: React.ReactNode;
  /** Devolve false enquanto arrastar não pode fechar (ex.: salvando). */
  podeFecharArrastando?: () => boolean;
  /** Fica acima da folha de evolução (z-60). */
  acima?: boolean;
}) {
  // Arrastar para baixo pela alça ou pelo título fecha a folha. O miolo
  // rola à parte: se o puxão nascer na área que rola, o celular engole o gesto.
  const painelRef = useRef<HTMLDivElement>(null);
  useArrastarFechar(painelRef, onFechar, podeFecharArrastando, aberto);
  return (
    <ModalBion
      foraFecha={foraFecha}
      aberto={aberto}
      onFechar={onFechar}
      titulo={titulo}
      descricao={subtitulo}
      sheet
      sheetAte="md"
      largura={largura}
      overlay="bg-black/70 bm-sheet-fundo"
      camada={acima ? "z-[80]" : "z-50"}
    >
      {/* A alça fica FORA da área que rola. No celular, rolagem e puxão no
          mesmo elemento: o navegador come o gesto e a folha não fecha. */}
      <div ref={painelRef} className={`bm-sheet ${className} ${poppins.variable} flex max-h-[88dvh] flex-col overflow-hidden bg-white text-[#242424] dark:bg-[#181b20] dark:text-[#f2f6fc]`}>
        <div data-arrastar className="touch-none px-5 pt-3 pb-2 md:hidden">
          <div className="mx-auto h-1.5 w-12 rounded-full bg-bion-ink/20 dark:bg-white/25" aria-hidden />
        </div>
        <div data-arrastar className="mb-1 flex touch-none items-start justify-between gap-3 px-5 pb-3">
          <div className="min-w-0">
            <h2 className="text-[20px] font-medium leading-tight">{titulo}</h2>
            {subtitulo ? <p className="text-sm text-bion-ink/75 dark:text-bion-paper/75 mt-0.5">{subtitulo}</p> : null}
          </div>
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="shrink-0 w-10 h-10 rounded-full inline-flex items-center justify-center bg-bion-ink/8 dark:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="bp-coluna min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </ModalBion>
  );
}

/** Rótulo + campo de formulário com o visual do app. */
export function Campo({
  rotulo,
  ajuda,
  erro,
  children,
}: {
  rotulo: string;
  ajuda?: string;
  erro?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75">{rotulo}</span>
      <div className="mt-1">{children}</div>
      {erro ? (
        <span className="block text-xs font-semibold text-red-700 dark:text-red-300 mt-1" role="alert">
          {erro}
        </span>
      ) : ajuda ? (
        <span className="block text-xs text-bion-ink/70 dark:text-bion-paper/70 mt-1">{ajuda}</span>
      ) : null}
    </label>
  );
}

