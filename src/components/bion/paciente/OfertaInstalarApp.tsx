"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { estaNoAppNativo } from "@/lib/app-nativo";

type PromptInstalacao = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function jaInstalado(): boolean {
  if (typeof window === "undefined") return false;
  if (estaNoAppNativo()) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  return window.matchMedia?.("(display-mode: standalone)").matches === true;
}

/**
 * Download opcional. Quem quiser segue no navegador: nenhum passo exige instalar.
 * Não aponta loja — o app é PWA (adicionar à tela inicial).
 */
export function OfertaInstalarApp({ mostrarContinuar = true }: { mostrarContinuar?: boolean }) {
  const [instalado, setInstalado] = useState(false);
  const [prompt, setPrompt] = useState<PromptInstalacao | null>(null);
  const [ios, setIos] = useState(false);
  const [pediu, setPediu] = useState(false);
  // M-12: cancelar a instalação não podia esconder o botão para sempre.
  const [recusou, setRecusou] = useState(false);

  useEffect(() => {
    // Estado que só existe no navegador (instalado/userAgent). Lido no quadro
    // seguinte: evita divergência de hidratação (SSR não conhece nenhum dos
    // dois) e o setState síncrono dentro do efeito, que o React 19 proíbe.
    const nav = navigator as Navigator & { userAgent?: string };
    const id = requestAnimationFrame(() => {
      setInstalado(jaInstalado());
      setIos(/iPad|iPhone|iPod/.test(nav.userAgent ?? ""));
    });
    const aoOferecer = (e: Event) => {
      e.preventDefault();
      setPrompt(e as PromptInstalacao);
    };
    window.addEventListener("beforeinstallprompt", aoOferecer);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("beforeinstallprompt", aoOferecer);
    };
  }, []);

  const baixar = async () => {
    if (!prompt) return;
    const atual = prompt;
    await atual.prompt();
    // M-12: `beforeinstallprompt` só pode ser usado uma vez. Se o paciente
    // cancelou, avisamos por onde instalar depois, em vez de sumir com a
    // opção sem explicação.
    const escolha = await atual.userChoice?.catch(() => null);
    if (escolha?.outcome === "dismissed") setRecusou(true);
    setPediu(true);
    setPrompt(null);
  };

  return (
    <div className="mt-5 w-full space-y-3 self-stretch text-sm">
      {instalado ? (
        <p className="leading-relaxed opacity-80">O aplicativo já está nesta tela. Dá para seguir por aqui.</p>
      ) : (
        <>
          <p className="leading-relaxed opacity-80">
            Baixar o aplicativo é opcional. Se preferir, continue no navegador — a consulta fica na sua conta do mesmo jeito.
          </p>
          {prompt && !pediu ? (
            <button
              type="button"
              onClick={() => void baixar()}
              className="w-full min-h-12 rounded-full bg-[#76a1f3] px-4 py-3 text-sm font-semibold text-[#242424] dark:bg-[#9dbcf7] dark:text-[#0e1013]"
            >
              Baixar o aplicativo
            </button>
          ) : null}
          {ios && !prompt ? (
            <p className="leading-relaxed opacity-80">
              No iPhone ou iPad, abra o menu Compartilhar do Safari e toque em Adicionar à Tela de Início.
            </p>
          ) : null}
          {recusou ? (
            <p className="leading-relaxed opacity-80" role="status">
              Tudo bem. Se mudar de ideia, use o menu do navegador e escolha “Instalar aplicativo”.
            </p>
          ) : null}
        </>
      )}
      {mostrarContinuar ? (
        <Link
          href="/paciente"
          className="flex min-h-12 w-full items-center justify-center rounded-full border border-[#2f62c4]/30 px-4 py-3 text-sm font-semibold text-[#2f62c4] dark:border-[#9dbcf7]/40 dark:text-[#9dbcf7]"
        >
          Continuar no navegador
        </Link>
      ) : null}
    </div>
  );
}
