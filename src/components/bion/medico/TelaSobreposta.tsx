"use client";

import { useContext, useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { MensagensTopo, SinoTopo, TopoMedicoContexto } from "./TopoMedico";
import { PerfilMedicoTopo } from "./ficha/TopoFicha";

/** Topo padrão das telas do médico (rodada do menu): sino + perfil, como no
 *  Início. No celular o perfil some (CSS) e o sino fica. */
function TopoPadrao() {
  const topo = useContext(TopoMedicoContexto);
  if (!topo) return null;
  return (
    <>
      <MensagensTopo className="lg:hidden" />
      <SinoTopo className="lg:hidden" />
      <PerfilMedicoTopo {...topo.perfil} />
    </>
  );
}

/** Entrada do histórico de uma sobreposição que acabou de desmontar e ainda não voltou (ver useVoltarFecha). */
let saidaPendente: number | null = null;

/**
 * Fecha a sobreposição com o botão "voltar" do navegador/Android:
 * empurra uma entrada no histórico ao abrir e fecha no `popstate`.
 * Se a sobreposição fechar pela UI, consome a entrada extra.
 */
export function useVoltarFecha(aberto: boolean, onFechar: () => void) {
  const fecharRef = useRef(onFechar);
  useEffect(() => {
    fecharRef.current = onFechar;
  });
  useEffect(() => {
    if (!aberto) return;
    // Profundidade permite sobreposições aninhadas: só fecha quem ficou
    // "acima" da entrada atual do histórico.
    const topo = (window.history.state?.bmProfundidade as number | undefined) ?? 0;
    let profundidade = topo + 1;
    let viaVoltar = false;
    if (saidaPendente !== null && saidaPendente === topo) {
      // Troca de sobreposição no mesmo commit (ex.: outra conversa na lista): reaproveita a entrada do histórico
      // em vez de voltar e empilhar de novo; senão o "voltar" atrasado fecharia a tela recém-aberta.
      profundidade = topo;
      saidaPendente = null;
    } else {
      window.history.pushState({ ...window.history.state, bmProfundidade: profundidade }, "");
    }
    const aoVoltar = () => {
      const atual = (window.history.state?.bmProfundidade as number | undefined) ?? 0;
      if (atual < profundidade) {
        viaVoltar = true;
        fecharRef.current();
      }
    };
    window.addEventListener("popstate", aoVoltar);
    return () => {
      window.removeEventListener("popstate", aoVoltar);
      if (!viaVoltar && window.history.state?.bmProfundidade === profundidade) {
        saidaPendente = profundidade;
        queueMicrotask(() => {
          if (saidaPendente === profundidade) {
            saidaPendente = null;
            window.history.back();
          }
        });
      }
    };
  }, [aberto]);
}

/** Tela cheia sobre o app (dentro da moldura de 430px), com botão voltar. */
export function TelaSobreposta({
  titulo,
  subtitulo,
  onFechar,
  acoes,
  children,
  rodape,
  classe,
  extraCabecalho,
  topoPadrao = true,
  barra,
}: {
  /** Etapa 5, rodada 2: barra inferior do celular encostada embaixo, DENTRO
   *  da camada (faz parte do diálogo; o conteúdo termina acima dela). */
  barra?: ReactNode;
  /** Sino + perfil no fim do topo (desligue quando a tela monta o próprio). */
  topoPadrao?: boolean;
  /** Classe extra na camada (ex.: ficha do médico em página inteira). */
  classe?: string;
  /** Conteúdo extra no cabeçalho (ex.: abas), abaixo no celular. */
  extraCabecalho?: ReactNode;
  titulo: string;
  subtitulo?: string;
  onFechar: () => void;
  acoes?: ReactNode;
  children: ReactNode;
  rodape?: ReactNode;
}) {
  useVoltarFecha(true, onFechar);
  const voltarRef = useRef<HTMLButtonElement>(null);
  const raizRef = useRef<HTMLDivElement>(null);
  const fecharRef = useRef(onFechar);
  useEffect(() => {
    fecharRef.current = onFechar;
  });

  useEffect(() => {
    // G-06: aria-modal sem prender o foco deixava o Tab escapar para o menu
    // atrás da sobreposição. Guarda quem estava focado para devolver ao fechar.
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    voltarRef.current?.focus();
    const focaveis = () => {
      const raiz = raizRef.current;
      if (!raiz) return [] as HTMLElement[];
      const lista = raiz.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      // offsetParent nulo = escondido; não entra no ciclo do Tab.
      return Array.from(lista).filter((el) => el.offsetParent !== null);
    };
    const aoTeclar = (e: KeyboardEvent) => {
      // Um bottom sheet (Radix) aberto por cima prende o próprio foco.
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      if (e.key === "Tab") {
        const lista = focaveis();
        if (!lista.length) return;
        const primeiro = lista[0];
        const ultimo = lista[lista.length - 1];
        if (!raizRef.current?.contains(document.activeElement)) {
          e.preventDefault();
          primeiro.focus();
        } else if (e.shiftKey && document.activeElement === primeiro) {
          e.preventDefault();
          ultimo.focus();
        } else if (!e.shiftKey && document.activeElement === ultimo) {
          e.preventDefault();
          primeiro.focus();
        }
        return;
      }
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Sobreposições empilhadas (ficha aberta pela agenda): só a de cima fecha.
      const todas = document.querySelectorAll(".bm-sobreposicao");
      if (raizRef.current && todas.length > 1 && todas[todas.length - 1] !== raizRef.current) return;
      fecharRef.current();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => {
      window.removeEventListener("keydown", aoTeclar);
      if (anterior?.isConnected) anterior.focus();
    };
  }, []);

  return (
    <div ref={raizRef} className={`bm-sobreposicao absolute inset-0 z-40 flex flex-col ${classe ?? ""}`} role="dialog" aria-modal="true" aria-label={titulo}>
      <header className={`bp-safe-top shrink-0 px-4 pt-3 pb-3 flex items-center gap-3 border-b border-bion-ink/10 dark:border-white/10 ${extraCabecalho ? "flex-wrap bm-sobreposicao-cab" : ""}`}>
        <button
          ref={voltarRef}
          type="button"
          onClick={onFechar}
          aria-label="Voltar"
          className="w-10 h-10 rounded-full inline-flex items-center justify-center bg-bion-ink/8 dark:bg-white/10"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-black truncate">{titulo}</h2>
          {subtitulo ? <p className="text-xs text-bion-ink/75 dark:text-bion-paper/75 truncate">{subtitulo}</p> : null}
        </div>
        {extraCabecalho}
        {acoes}
        {topoPadrao ? <TopoPadrao /> : null}
      </header>
      <div className={`flex-1 overflow-y-auto bp-coluna ${rodape || barra ? "" : "pb-[env(safe-area-inset-bottom)]"}`}>{children}</div>
      {rodape ? <div className="shrink-0 bp-safe-bottom border-t border-bion-ink/10 dark:border-white/10">{rodape}</div> : null}
      {barra}
    </div>
  );
}
