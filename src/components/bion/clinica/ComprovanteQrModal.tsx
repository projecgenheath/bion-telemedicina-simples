"use client";

import { useState } from "react";
import { Check, Copy, Printer, ShieldAlert, X } from "lucide-react";
import type { ComprovanteConsultaDTO } from "@/lib/acesso-consulta";
import { formatarDataBr } from "./tipos";

type FormatoPapel = "A4" | "A5";

function formatarValidade(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  });
}

export function ComprovanteQrModal({
  comprovante,
  onFechar,
  emissorRevogacao = "clínica",
}: {
  comprovante: ComprovanteConsultaDTO;
  onFechar: () => void;
  /** Texto de quem pode revogar o acesso (padrão "clínica"; o captador passa o seu). */
  emissorRevogacao?: string;
}) {
  const [formato, setFormato] = useState<FormatoPapel>("A5");
  const [copiado, setCopiado] = useState(false);

  const copiarLink = () => {
    void navigator.clipboard
      ?.writeText(comprovante.linkAcesso)
      .then(() => {
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2500);
      })
      .catch(() => {});
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 bion-print-root"
      role="dialog"
      aria-modal="true"
      aria-label="Comprovante da teleconsulta com QR Code"
    >
      {/* CSS de impressão isolada: imprime APENAS o comprovante em A4 ou A5, sem menus nem botões */}
      <style>{
        `@page { size: ${formato} portrait; margin: ${formato === "A5" ? "10mm" : "14mm"}; }
        @media print {
          body * { visibility: hidden !important; }
          #comprovante-bion-print, #comprovante-bion-print * { visibility: visible !important; }
          #comprovante-bion-print {
            position: fixed !important;
            inset: 0 !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            background: #ffffff !important;
            color: #111111 !important;
          }
          .bion-no-print { display: none !important; }
        }`
      }</style>

      <div className="w-full max-w-2xl rounded-3xl border border-border bg-card shadow-2xl overflow-hidden max-h-[92svh] flex flex-col">
        {/* Barra superior de ações (não impressa) */}
        <div className="bion-no-print flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-border bg-muted/40">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted-foreground">Formato:</span>
            <div className="inline-flex rounded-xl border border-border bg-background p-0.5">
              {(["A5", "A4"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormato(f)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                    formato === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copiarLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-background text-xs font-semibold hover:bg-muted"
            >
              {copiado ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiado ? "Link copiado" : "Copiar link"}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden />
              Imprimir ({formato})
            </button>
            <button
              type="button"
              onClick={onFechar}
              className="p-1.5 rounded-xl hover:bg-muted"
              aria-label="Fechar comprovante"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Folha imprimível */}
        <div className="overflow-y-auto p-5 bg-muted/20 flex justify-center">
          <article
            id="comprovante-bion-print"
            className={`w-full bg-white text-neutral-900 border border-neutral-300 rounded-2xl shadow-xs ${
              formato === "A5" ? "max-w-md p-5 space-y-4" : "max-w-xl p-8 space-y-5"
            }`}
          >
            {/* Cabeçalho */}
            <header className="border-b border-neutral-300 pb-3 flex items-baseline justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                  BION Telemedicina
                </p>
                <h2 className="text-lg font-extrabold text-neutral-900 leading-tight">
                  {comprovante.clinicaNome}
                </h2>
              </div>
              <span className="text-xs font-semibold text-neutral-600 whitespace-nowrap">
                Comprovante de acesso
              </span>
            </header>

            {/* Aviso de sigilo em destaque */}
            <div className="rounded-xl border-2 border-neutral-900 bg-neutral-100 p-3 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-neutral-900" aria-hidden />
              <div className="space-y-0.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-neutral-900">
                  Aviso de sigilo
                </p>
                <p className="text-xs leading-snug text-neutral-800">
                  {comprovante.avisoSigilo}
                </p>
              </div>
            </div>

            {/* Dados estritamente whitelistados (sem CPF, sem especialidade, sem motivo) */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs border-b border-neutral-200 pb-4">
              <div className="col-span-2">
                <dt className="text-[10px] font-bold uppercase tracking-wide text-neutral-500">Paciente</dt>
                <dd className="text-sm font-bold text-neutral-900">{comprovante.pacienteNome}</dd>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <dt className="text-[10px] font-bold uppercase tracking-wide text-neutral-500">Médico</dt>
                <dd className="font-semibold text-neutral-900">
                  {comprovante.medicoNome}
                  {comprovante.medicoCrm ? ` · ${comprovante.medicoCrm}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-wide text-neutral-500">
                  Data e horário (Brasília)
                </dt>
                <dd className="font-bold text-neutral-900 tabular-nums">
                  {formatarDataBr(comprovante.data)} às {comprovante.horario}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[10px] font-bold uppercase tracking-wide text-neutral-500">
                  Validade do acesso
                </dt>
                <dd className="font-medium text-neutral-700 tabular-nums">
                  Válido até {formatarValidade(comprovante.expiraEm)} (sujeito a revogação pela {emissorRevogacao})
                </dd>
              </div>
            </dl>

            {/* QR Code + Link */}
            <div className="flex flex-col items-center text-center space-y-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={comprovante.qrCodeDataUrl}
                alt="QR Code de acesso à teleconsulta"
                className={`rounded-lg border border-neutral-200 ${formato === "A5" ? "w-44 h-44" : "w-56 h-56"}`}
              />
              <div className="w-full rounded-lg bg-neutral-100 border border-neutral-200 px-3 py-2">
                <p className="text-[10px] font-bold uppercase tracking-wide text-neutral-500 mb-0.5">
                  Link de acesso
                </p>
                <p className="text-[11px] font-mono break-all text-neutral-900 select-all">
                  {comprovante.linkAcesso}
                </p>
              </div>
            </div>

            {/* Instruções */}
            <ol className="list-decimal list-inside space-y-1 text-xs text-neutral-700 pt-1">
              {comprovante.instrucoes.map((linha, idx) => (
                <li key={idx} className="leading-snug">
                  {linha}
                </li>
              ))}
            </ol>
          </article>
        </div>
      </div>
    </div>
  );
}
