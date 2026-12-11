"use client";

import { useEffect, useRef, useState } from "react";
import { Clock3, Lock, ShieldCheck } from "lucide-react";
import { fmtValorBRL } from "@/lib/bion-tipos";
import { RESERVA_CONSULTA_MIN } from "@/lib/stripe-checkout-logica";
import { PagamentoNoApp } from "../PagamentoNoApp";
import { useVoltarFecha } from "../useVoltarFecha";
import { useFocoDialogo } from "../useFocoDialogo";
import { useArrastarFechar } from "../useArrastarFechar";
import type { ResumoCobranca } from "../pagamento-stripe-cliente";

/**
 * Cartão de pagamento da consulta, aberto assim que o horário é reservado.
 *
 * É uma folha própria (não um bloco dentro da conversa): o formulário do
 * Stripe ocupa a altura toda e rola, então o botão de pagar não fica cortado
 * embaixo. O resumo (o que, quando e quanto) chega junto com a sessão.
 */
export function PagamentoReservado({ consultaId, onFechar }: { consultaId: string; onFechar: () => void }) {
  const raizRef = useRef<HTMLDivElement>(null);
  const painelRef = useRef<HTMLDivElement>(null);
  const [resumo, setResumo] = useState<ResumoCobranca | null>(null);
  const [agora, setAgora] = useState<number | null>(null);

  useVoltarFecha(true, onFechar);
  useFocoDialogo(true, onFechar, raizRef);
  useArrastarFechar(painelRef, onFechar);

  // Relógio só no cliente: evita diferença entre o HTML do servidor e a tela.
  useEffect(() => {
    const t = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const quando = resumo?.quando ? formatarQuando(resumo.quando) : null;
  const restanteSeg = resumo?.reservaExpiraEm && agora !== null
    ? Math.max(0, Math.floor((Date.parse(resumo.reservaExpiraEm) - agora) / 1000))
    : null;
  const vencido = restanteSeg !== null && restanteSeg <= 0;

  return (
    <div
      ref={raizRef}
      className="bpp-sheet-raiz bp2-sheet bp2-sheet-e5 bp2-v2 absolute inset-0 z-[90] flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-pagamento-consulta"
    >
      <button type="button" className="absolute inset-0 bpp-sheet-veu" aria-label="Fechar pagamento" onClick={onFechar} />
      <div
        ref={painelRef}
        className="bpp-sheet-painel relative flex max-h-[94svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bpp-sheet border-t bpp-sheet-borda shadow-[0_-12px_40px_rgba(2,8,26,0.35)]"
      >
        <div data-arrastar className="px-5 pt-3 pb-2 touch-none">
          <div className="mx-auto h-1.5 w-12 rounded-full bpp-sheet-alca" aria-hidden />
        </div>

        <div data-arrastar className="px-5 pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="titulo-pagamento-consulta" className="text-lg font-bold">
                Pagamento da consulta
              </h2>
              <p className="mt-0.5 text-xs bpp-sheet-suave">Ambiente seguro do Stripe</p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-600/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
              <Lock className="h-3 w-3" aria-hidden /> Seguro
            </span>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-8">
          {resumo ? (
            <div className="rounded-2xl border bpp-sheet-borda bpp-sheet-campo p-4">
              <div className="text-sm font-semibold leading-snug">{resumo.titulo}</div>
              {quando ? <div className="mt-1 text-xs bpp-sheet-suave">{quando}</div> : null}
              <div className="mt-3 flex items-baseline justify-between gap-3 border-t bpp-sheet-borda pt-3">
                <span className="text-xs font-semibold uppercase tracking-wider bpp-sheet-suave">Total</span>
                <span className="text-2xl font-bold">{fmtValorBRL(resumo.valorCentavos / 100)}</span>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border bpp-sheet-borda bpp-sheet-campo p-4">
              <div className="h-4 w-2/3 animate-pulse rounded bg-bion-ink/10 dark:bg-white/10" />
              <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-bion-ink/10 dark:bg-white/10" />
            </div>
          )}

          <p className={`mt-3 flex items-start gap-2 text-xs leading-relaxed ${vencido ? "font-semibold text-amber-800 dark:text-amber-200" : "bpp-sheet-suave"}`}>
            <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {vencido ? (
              <span>O tempo da reserva acabou. Conclua o pagamento para manter o horário; se ele já foi liberado, escolha outro.</span>
            ) : restanteSeg !== null ? (
              <span>
                Horário reservado por <strong className="tabular-nums">{formatarRestante(restanteSeg)}</strong>. Conclua o pagamento para confirmar.
              </span>
            ) : (
              <span>O horário fica reservado por {RESERVA_CONSULTA_MIN} minutos enquanto você paga.</span>
            )}
          </p>

          <div className="mt-4">
            <PagamentoNoApp alvo={{ consultaId }} consultaIdVolta={consultaId} onResumo={setResumo} />
          </div>

          <div className="mt-4 space-y-1.5 text-xs leading-relaxed bpp-sheet-suave">
            <p className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              Pagamento processado pelo Stripe. A BION não vê o número do seu cartão.
            </p>
            <p>Nada é cobrado antes de você confirmar. A consulta é confirmada na hora em que o pagamento é aprovado.</p>
          </div>

          <button type="button" onClick={onFechar} className="bion-toque mt-4 w-full rounded-full border border-bion-ink/15 py-3 text-sm font-semibold dark:border-white/20">
            Agora não
          </button>
          <p className="mt-2 text-center text-xs bpp-sheet-suave">
            Sem pagamento, o horário volta a ficar livre em {RESERVA_CONSULTA_MIN} minutos. Nada é cobrado.
          </p>
        </div>
      </div>
    </div>
  );
}

/** "sex., 11 de dez., 14:30" no fuso de Brasília. */
function formatarQuando(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function formatarRestante(seg: number): string {
  const m = Math.floor(seg / 60);
  const s = seg % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}