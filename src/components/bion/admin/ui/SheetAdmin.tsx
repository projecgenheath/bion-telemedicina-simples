"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Drawer } from "vaul";
import { X } from "lucide-react";
import { useCascaLarga } from "./preferencias";
import { poppinsAdmin } from "../fonte-admin";
import "../admin.css";

/**
 * Sheet do admin (vaul, já instalado): arrastável no celular (sobe do
 * rodapé, arrastar para baixo fecha) e painel lateral à direita no layout
 * largo (≥ 768 px, a mesma casca do trilho). Foco preso, ESC e "voltar" do overlay vêm do vaul/Radix.
 *
 * `alteracoesPendentes`: enquanto true, arrastar/ESC/clicar fora NÃO fecham;
 * o botão fechar pergunta "Descartar alterações?" antes.
 */
export function SheetAdmin({
  aberto,
  onFechar,
  titulo,
  descricao,
  alteracoesPendentes = false,
  rodape,
  children,
}: {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  descricao?: string;
  alteracoesPendentes?: boolean;
  rodape?: ReactNode;
  children: ReactNode;
}) {
  const largo = useCascaLarga();
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);
  const alertaRef = useRef<HTMLDivElement>(null);
  const continuarRef = useRef<HTMLButtonElement>(null);
  const corpoRef = useRef<HTMLDivElement>(null);
  // Ao fechar por fora, esquece a pergunta pendente (ajuste durante o render).
  const [abertoAntes, setAbertoAntes] = useState(aberto);
  if (aberto !== abertoAntes) {
    setAbertoAntes(aberto);
    if (!aberto) setConfirmandoSaida(false);
  }

  // A pergunta de descarte é uma camada dentro do sheet: o foco vai para a
  // saída segura ("Continuar editando") e não vaza para o formulário atrás.
  useEffect(() => {
    if (confirmandoSaida) continuarRef.current?.focus();
  }, [confirmandoSaida]);

  const aoTeclarAlerta = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setConfirmandoSaida(false);
      return;
    }
    if (e.key !== "Tab") return;
    const botoes = alertaRef.current?.querySelectorAll<HTMLButtonElement>("button");
    if (!botoes || botoes.length === 0) return;
    const primeiro = botoes[0];
    const ultimo = botoes[botoes.length - 1];
    if (e.shiftKey && document.activeElement === primeiro) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primeiro.focus();
    }
  };

  const pedirFechar = () => {
    if (alteracoesPendentes) setConfirmandoSaida(true);
    else onFechar();
  };

  return (
    <Drawer.Root
      open={aberto}
      onOpenChange={(o) => {
        if (!o) pedirFechar();
      }}
      direction={largo ? "right" : "bottom"}
      dismissible={!alteracoesPendentes}
      shouldScaleBackground={false}
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Drawer.Content
          className={`ba-escopo ba-sheet ${poppinsAdmin.variable} fixed z-50 flex flex-col outline-none ${
            largo
              ? "right-0 top-0 bottom-0 w-[480px] max-w-[92vw] border-l"
              : "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[20px]"
          }`}
          onOpenAutoFocus={(e) => {
            // Sem isso o vaul foca o container e o teclado começa no botão
            // Fechar; o primeiro campo (o motivo real do sheet) ficava a
            // vários Tabs de distância.
            const alvo = corpoRef.current?.querySelector<HTMLElement>(
              'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="radio"]:not([disabled])',
            );
            if (!alvo) return;
            e.preventDefault();
            alvo.focus();
          }}
        >
          {!largo ? <Drawer.Handle className="!mt-3 !mb-1 !w-12 !h-1.5 !bg-current opacity-25" /> : null}
          <header className={`flex items-start justify-between gap-3 px-5 ${largo ? "pt-6" : "pt-2"} pb-3`}>
            <div className="min-w-0">
              <Drawer.Title className="text-lg font-semibold leading-tight">{titulo}</Drawer.Title>
              {descricao ? (
                <Drawer.Description className="text-sm ba-texto-2 mt-0.5">{descricao}</Drawer.Description>
              ) : (
                <Drawer.Description className="sr-only">{titulo}</Drawer.Description>
              )}
            </div>
            <button type="button" onClick={pedirFechar} aria-label="Fechar" className="ba-icone-botao shrink-0">
              <X className="w-5 h-5" aria-hidden />
            </button>
          </header>

          {confirmandoSaida ? (
            <div
              ref={alertaRef}
              role="alertdialog"
              aria-labelledby="ba-descartar-titulo"
              aria-describedby="ba-descartar-texto"
              onKeyDown={aoTeclarAlerta}
              className="mx-5 mb-3 ba-card"
              data-tom="atencao"
              data-denso="true"
            >
              <p id="ba-descartar-titulo" className="text-sm font-bold">Descartar as alterações?</p>
              <p id="ba-descartar-texto" className="text-xs ba-texto-2 mt-0.5">O que você preencheu neste formulário será perdido.</p>
              <div className="mt-3 flex gap-2">
                <button ref={continuarRef} type="button" className="ba-botao ba-botao-secundario" onClick={() => setConfirmandoSaida(false)}>
                  Continuar editando
                </button>
                <button
                  type="button"
                  className="ba-botao ba-botao-perigo"
                  onClick={() => {
                    setConfirmandoSaida(false);
                    onFechar();
                  }}
                >
                  Descartar
                </button>
              </div>
            </div>
          ) : null}

          <div ref={corpoRef} className="flex-1 overflow-y-auto ba-coluna px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
          {rodape ? (
            <footer className="shrink-0 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t" style={{ borderColor: "var(--ba-borda)" }}>
              {rodape}
            </footer>
          ) : null}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
