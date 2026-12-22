"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { ComissoesCaptadorDTO } from "@/lib/captador-repasses";
import type { StatusComissaoCaptador } from "@/lib/captadores-modelo";

const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const dataBr = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";

const ROTULO_COMISSAO: Record<StatusComissaoCaptador, { txt: string; cls: string }> = {
  prevista: { txt: "Prevista", cls: "bg-muted text-muted-foreground" },
  confirmada: { txt: "A receber", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  paga: { txt: "Paga", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  estornada: { txt: "Estornada", cls: "bg-destructive/10 text-destructive" },
};

/** Comissões e repasses REAIS do captador (PR 7). Sem dado clínico e sem CPF. */
export function ComissoesCaptador() {
  const [dados, setDados] = useState<ComissoesCaptadorDTO | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch("/api/captador/comissoes", { cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as ComissoesCaptadorDTO & { erro?: string };
      if (!res.ok) {
        setErro(d.erro ?? "Não foi possível carregar suas comissões.");
        return;
      }
      setDados(d);
    } catch {
      setErro("Falha de conexão ao carregar suas comissões.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 0);
    return () => clearTimeout(t);
  }, [carregar]);

  const r = dados?.resumo;
  const numeros: [string, string][] = [
    ["Carteira ativa (12 meses)", r ? String(r.carteiraAtivos) : "—"],
    ["Reservas", r ? String(r.carteiraReservados) : "—"],
    ["A receber", r ? reais(r.aReceberCentavos) : "—"],
    ["Já recebido", r ? reais(r.pagasCentavos) : "—"],
    ["Estornado", r ? reais(r.estornadasCentavos) : "—"],
  ];

  return (
    <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Comissões e repasses</h2>
          <p className="text-sm text-muted-foreground">
            Você recebe 7,5% de cada consulta paga dos pacientes da sua carteira, por 12 meses. Consulta cancelada,
            reembolsada ou contestada no cartão não gera comissão.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void carregar()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-semibold hover:bg-muted/60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${carregando ? "animate-spin" : ""}`} aria-hidden />
          Atualizar
        </button>
      </div>

      {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}

      <dl className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {numeros.map(([rotulo, valor]) => (
          <div key={rotulo} className="rounded-2xl border border-border p-3">
            <dt className="text-xs text-muted-foreground">{rotulo}</dt>
            <dd className="text-lg font-bold tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Repasses</h3>
        {dados && dados.repasses.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum repasse ainda.</p>
        ) : null}
        <ul className="space-y-2">
          {dados?.repasses.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 rounded-2xl border border-border p-3 text-sm">
              <div className="min-w-0">
                <p className="font-semibold">{p.status === "pago" ? `Pago em ${dataBr(p.pagoEm)}` : "Aguardando pagamento"}</p>
                <p className="text-xs text-muted-foreground break-words">
                  {p.quantidadeConsultas} {p.quantidadeConsultas === 1 ? "consulta" : "consultas"}
                  {p.referenciaPagamento ? ` · Ref. PIX ${p.referenciaPagamento}` : ` · gerado em ${dataBr(p.criadoEm)}`}
                </p>
              </div>
              <p className="shrink-0 font-bold tabular-nums">{reais(p.valorTotalCentavos)}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Comissões mais recentes</h3>
        {dados && dados.comissoes.length === 0 ? (
          <p className="text-sm text-muted-foreground">As comissões aparecem aqui quando o paciente paga a consulta.</p>
        ) : null}
        <ul className="space-y-2">
          {dados?.comissoes.map((c) => {
            const s = ROTULO_COMISSAO[c.status];
            return (
              <li key={c.id} className="flex items-center justify-between gap-3 rounded-2xl border border-border p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{c.paciente}</p>
                  <p className="text-xs text-muted-foreground">
                    Consulta de {reais(c.valorConsultaCentavos)}, paga em {dataBr(c.confirmadaEm)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className={`font-bold tabular-nums ${c.status === "estornada" ? "line-through text-muted-foreground" : ""}`}>
                    {reais(c.valorCentavos)}
                  </p>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.cls}`}>{s.txt}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
