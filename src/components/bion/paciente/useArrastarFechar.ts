"use client";

import { useEffect, useRef, type RefObject } from "react";
import { deslocamentoVisivel, deveFecharArrasto, ehArrastoParaBaixo } from "./arrastar-fechar";

/** Altura (px) do topo da janela que sempre arrasta: alça + título. */
const ZONA_TOPO_PX = 72;

/**
 * Arrastar para baixo fecha a janela de baixo (sheet) do paciente.
 * - Pela alça/título (topo do painel ou `[data-arrastar]`) sempre funciona,
 *   mesmo sobre a lista de dias (rolagem horizontal) ou campos.
 * - Pelo conteúdo só quando o painel está rolado no topo, e nunca a partir de
 *   textarea/input/select nem de listas com rolagem horizontal ou interna.
 * - Fecha passando de ~120px ou num peteleco; senão volta ao lugar.
 * Usa touch events nativos (passive: false) para poder impedir a rolagem
 * da página só quando o gesto já é um arrasto para baixo.
 */
export function useArrastarFechar(
  painelRef: RefObject<HTMLElement | null>,
  onFechar: () => void,
  /**
   * M-47: devolve `false` enquanto não pode fechar (ex.: envio em curso). Sem
   * isso, arrastar durante o envio tirava a folha da tela mas `fechar()`
   * recusava — ficava um véu invisível bloqueando os cliques.
   */
  podeFechar?: () => boolean,
  /**
   * Folhas do médico (Radix) ficam montadas com o conteúdo desmontado
   * enquanto fechadas: passe `aberto` para o gesto ser ligado quando o
   * painel entra na tela.
   */
  aberto = true,
) {
  const fecharRef = useRef(onFechar);
  const podeRef = useRef(podeFechar);
  useEffect(() => {
    fecharRef.current = onFechar;
    podeRef.current = podeFechar;
  });

  useEffect(() => {
    if (!aberto) return;
    let cancelado = false;
    let quadro = 0;
    let tentativas = 0;
    let limpar = () => {};

    const ligar = () => {
      if (cancelado) return;
      const painel = painelRef.current;
      // O Radix monta o portal no quadro seguinte. Sem esta espera o
      // efeito roda com a ref vazia e o puxão nunca fecha a folha.
      if (!painel) {
        if (tentativas++ < 30) quadro = requestAnimationFrame(ligar);
        return;
      }
      const semMovimento = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

      let ativo = false; // toque elegível começou
      let arrastando: boolean | null = null;
      let doTopo = false;
      let x0 = 0, y0 = 0, t0 = 0, ultY = 0, ultT = 0, vel = 0;

    function bloqueiaConteudo(alvo: Element | null): boolean {
      for (let el = alvo; el && el !== painel; el = el.parentElement) {
        if (el.matches("textarea, input, select, [contenteditable=''], [contenteditable='true'], [data-sem-arrastar]")) return true;
        const cs = getComputedStyle(el);
        if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth) return true;
        if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && el.scrollHeight > el.clientHeight && el.scrollTop > 0) return true;
      }
      return false;
    }

    function aplicar(dy: number, transicao: boolean) {
      if (!painel) return;
      painel.style.transition = transicao && !semMovimento ? "transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1)" : "none";
      painel.style.transform = dy ? `translateY(${dy}px)` : "";
    }

    function inicio(e: TouchEvent) {
      if (e.touches.length !== 1 || !painel) return;
      if (podeRef.current && !podeRef.current()) return;
      const t = e.touches[0];
      const alvo = e.target as Element | null;
      const topoPainel = painel.getBoundingClientRect().top;
      doTopo = t.clientY - topoPainel <= ZONA_TOPO_PX || !!alvo?.closest?.("[data-arrastar]");
      if (!doTopo && (painel.scrollTop > 0 || bloqueiaConteudo(alvo))) {
        ativo = false;
        return;
      }
      ativo = true;
      arrastando = null;
      x0 = t.clientX; y0 = t.clientY; t0 = ultT = e.timeStamp; ultY = y0; vel = 0;
    }

    function mover(e: TouchEvent) {
      if (!ativo || !painel) return;
      const t = e.touches[0];
      const dx = t.clientX - x0, dy = t.clientY - y0;
      if (arrastando === null) {
        const d = ehArrastoParaBaixo(dx, dy);
        if (d === null) return;
        // Conteúdo: só arrasta se ainda está no topo. Topo: sempre.
        arrastando = d && (doTopo || painel.scrollTop <= 0);
        if (!arrastando) { ativo = false; return; }
        // A animação de entrada (fill: both) prenderia o transform.
        painel.style.animation = "none";
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      if (e.cancelable) e.preventDefault();
      const dt = e.timeStamp - ultT;
      if (dt > 0) vel = (t.clientY - ultY) / dt;
      ultY = t.clientY; ultT = e.timeStamp;
      aplicar(deslocamentoVisivel(dy), false);
    }

    function fim() {
      if (!ativo) return;
      ativo = false;
      if (!arrastando) return;
      arrastando = null;
      const dy = ultY - y0;
      if (deveFecharArrasto(dy, vel)) {
        // O envio pode ter começado durante o arrasto.
        if (podeRef.current && !podeRef.current()) { aplicar(0, true); return; }
        if (semMovimento) { fecharRef.current(); return; }
        aplicar(painel!.offsetHeight + 40, true);
        window.setTimeout(() => fecharRef.current(), 180);
      } else {
        aplicar(0, true);
      }
    }

      // Capture: o navegador do celular decide a rolagem antes do borbulhar.
      // No capture o preventDefault ainda alcança o gesto da alça.
      painel.addEventListener("touchstart", inicio, { passive: true });
      painel.addEventListener("touchmove", mover, { passive: false, capture: true });
      painel.addEventListener("touchend", fim);
      painel.addEventListener("touchcancel", fim);
      limpar = () => {
        painel.removeEventListener("touchstart", inicio);
        painel.removeEventListener("touchmove", mover, true);
        painel.removeEventListener("touchend", fim);
        painel.removeEventListener("touchcancel", fim);
      };
    };

    ligar();
    return () => {
      cancelado = true;
      cancelAnimationFrame(quadro);
      limpar();
    };
  }, [painelRef, aberto]);
}
