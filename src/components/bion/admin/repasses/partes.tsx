"use client";

import { ChevronRight } from "lucide-react";
import { ChipEstado } from "../ui/ChipEstado";
import { estadoRepasse } from "../rotulos";
import { brl, competenciaCurta, hora, rotuloDia } from "../tempo";
import type { Totais } from "./tipos";

export const quando = (iso: string | null | undefined, agora: number) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? `${rotuloDia(t, agora)} às ${hora(t)}` : "—";
};

/** Bruto → descontos → líquido (fórmula do servidor: bruto − comissão − taxas − reembolsos + multas − ajustes). */
export function Composicao({ t }: { t: Totais }) {
  const linhas: [string, number, "+" | "−" | ""][] = [
    ["Bruto das consultas", t.brutoCentavos, ""],
    ["Comissão do app", t.comissaoCentavos, "−"],
    ["Taxas do pagamento", t.taxasCentavos, "−"],
    ["Reembolsos", t.reembolsosCentavos, "−"],
    ["Multas recebidas", t.multasCentavos, "+"],
    ["Descontos de ajustes", t.ajustesCentavos, "−"],
  ];
  return (
    <dl className="text-sm">
      {linhas
        .filter(([, v, s]) => v !== 0 || s === "")
        .map(([r, v, s]) => (
          <div key={r} className="flex justify-between gap-3 py-1">
            <dt className="ba-texto-2">{r}</dt>
            <dd className="tabular-nums">
              {s === "−" ? "− " : s === "+" ? "+ " : ""}
              {brl(v)}
            </dd>
          </div>
        ))}
      <div className="flex justify-between gap-3 pt-2 mt-1 border-t border-[color:var(--ba-borda)] font-bold">
        <dt>Líquido ao médico</dt>
        <dd className="tabular-nums">{brl(t.liquidoCentavos)}</dd>
      </div>
    </dl>
  );
}

export type DadosCard = {
  chave: string;
  medico: string;
  competencia: string;
  status: string; // "previa" | "fechado" | "pago"
  totais: Totais;
  itens: number;
  linhaExtra?: string;
};

export function CardRepasse({ d, agora, onAbrir }: { d: DadosCard; agora: number; onAbrir?: () => void }) {
  const tom = d.status === "pago" ? "ok" : "dinheiro";
  const corpo = (
    <>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="font-bold leading-snug break-words">{d.medico}</p>
          <p className="text-xs ba-texto-2">
            {d.status === "previa" ? "Prévia de hoje" : `Competência ${competenciaCurta(d.competencia, agora)}`} · {d.itens} {d.itens === 1 ? "item" : "itens"}
          </p>
        </div>
        <ChipEstado estado={estadoRepasse(d.status)} className="shrink-0" />
      </div>
      <div className="flex items-end justify-between gap-3 mt-2">
        <div>
          <div className="ba-numero text-2xl">{brl(d.totais.liquidoCentavos)}</div>
          <p className="text-xs ba-texto-2">bruto {brl(d.totais.brutoCentavos)}</p>
        </div>
        {onAbrir ? <ChevronRight className="w-5 h-5 ba-texto-3 shrink-0" aria-hidden /> : null}
      </div>
      {d.linhaExtra ? <p className="text-xs ba-texto-2 mt-1">{d.linhaExtra}</p> : null}
    </>
  );
  if (!onAbrir)
    return (
      <div className="ba-card" data-tom={tom} data-denso="true">
        {corpo}
      </div>
    );
  return (
    <button type="button" onClick={onAbrir} className="ba-card w-full text-left" data-tom={tom} data-denso="true">
      {corpo}
    </button>
  );
}

