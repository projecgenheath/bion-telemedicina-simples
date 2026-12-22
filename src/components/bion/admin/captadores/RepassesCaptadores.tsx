"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { UserCheck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { TelaModulo } from "../ui/TelaModulo";
import { TabelaAdmin, type ColunaAdmin } from "../ui/TabelaAdmin";
import { ChipEstado } from "../ui/ChipEstado";
import { EstadoErro, EstadoVazio, Esqueleto } from "../ui/Estados";
import { SheetAdmin } from "../ui/SheetAdmin";
import { estadoCaptador, estadoRepasseCaptador } from "../rotulos";
import type { RepasseCaptadorDTO, SaldoCaptadorDTO } from "@/lib/captador-repasses";
import type { StatusRepasseCaptador } from "@/lib/captadores-modelo";
import { ehTipoChavePixCaptador, ROTULOS_TIPO_PIX_CAPTADOR } from "@/lib/captadores-validacao";

type Filtro = StatusRepasseCaptador | "todos";
const FILTROS: { id: Filtro; rotulo: string }[] = [
  { id: "aberto", rotulo: "Abertos" },
  { id: "pago", rotulo: "Pagos" },
  { id: "cancelado", rotulo: "Cancelados" },
  { id: "todos", rotulo: "Todos" },
];

const brl = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";
const consultas = (n: number) => `${n} ${n === 1 ? "consulta" : "consultas"}`;

function pix(tipo: string | null, chave: string | null): string {
  if (!chave) return "Sem chave PIX";
  return `${ehTipoChavePixCaptador(tipo) ? ROTULOS_TIPO_PIX_CAPTADOR[tipo] : "PIX"}: ${chave}`;
}

/** Repasse MANUAL ao captador: o admin faz o PIX no banco e registra aqui. */
export function RepassesCaptadores({ abas }: { abas: ReactNode }) {
  const [filtro, setFiltro] = useState<Filtro>("aberto");
  const [repasses, setRepasses] = useState<RepasseCaptadorDTO[]>([]);
  const [saldos, setSaldos] = useState<SaldoCaptadorDTO[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const [aberto, setAberto] = useState<RepasseCaptadorDTO | null>(null);
  const [referencia, setReferencia] = useState("");
  const [observacao, setObservacao] = useState("");
  const [cancelando, setCancelando] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/captadores/repasses?status=${filtro}`, { cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as {
        repasses?: RepasseCaptadorDTO[];
        saldos?: SaldoCaptadorDTO[];
        erro?: string;
      };
      if (!res.ok) {
        setErro(d.erro ?? "Não foi possível carregar os repasses.");
        return;
      }
      setRepasses(d.repasses ?? []);
      setSaldos(d.saldos ?? []);
    } catch {
      setErro("Falha de conexão ao carregar os repasses.");
    } finally {
      setCarregando(false);
    }
  }, [filtro]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 0);
    return () => clearTimeout(t);
  }, [carregar]);

  const abrir = (r: RepasseCaptadorDTO) => {
    setAberto(r);
    setReferencia("");
    setObservacao("");
    setCancelando(false);
    setErroAcao(null);
  };

  const gerar = async (s: SaldoCaptadorDTO) => {
    if (salvando) return;
    setSalvando(true);
    try {
      const res = await fetch("/api/admin/captadores/repasses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ captadorId: s.captadorId }),
      });
      const d = (await res.json().catch(() => ({}))) as { repasse?: RepasseCaptadorDTO; erro?: string };
      if (!res.ok || !d.repasse) {
        toast.error(d.erro ?? "Não foi possível gerar o repasse.");
      } else {
        toast.success("Repasse gerado. Faça o PIX e marque como pago.");
        abrir(d.repasse);
      }
      await carregar();
    } catch {
      toast.error("Falha de conexão ao gerar o repasse.");
    } finally {
      setSalvando(false);
    }
  };

  const enviar = async (acao: "marcar_pago" | "cancelar") => {
    if (!aberto || salvando) return;
    setErroAcao(null);
    if (acao === "marcar_pago" && referencia.trim().length < 3) {
      setErroAcao("Informe a referência do PIX.");
      return;
    }
    setSalvando(true);
    try {
      const res = await fetch(`/api/admin/captadores/repasses/${encodeURIComponent(aberto.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(
          acao === "marcar_pago"
            ? { acao, referenciaPagamento: referencia, observacao, valorEsperadoCentavos: aberto.valorTotalCentavos }
            : { acao, observacao },
        ),
      });
      const d = (await res.json().catch(() => ({}))) as { erro?: string };
      if (!res.ok) {
        setErroAcao(d.erro ?? "Não foi possível salvar.");
      } else {
        toast.success(acao === "marcar_pago" ? "Repasse marcado como pago." : "Lote cancelado. As comissões voltaram a ficar livres.");
        setAberto(null);
      }
      await carregar();
    } catch {
      setErroAcao("Falha de conexão ao salvar.");
    } finally {
      setSalvando(false);
    }
  };

  const colunas: ColunaAdmin<RepasseCaptadorDTO>[] = [
    {
      id: "captador",
      titulo: "Captador",
      render: (r) => (
        <div className="min-w-0">
          <p className="font-semibold truncate">{r.captadorNome}</p>
          <p className="text-xs ba-texto-2">Gerado em {dia(r.criadoEm)}</p>
        </div>
      ),
    },
    { id: "pix", titulo: "Chave PIX", render: (r) => <span className="text-xs break-all">{pix(r.tipoChavePix, r.chavePix)}</span> },
    { id: "consultas", titulo: "Consultas", tipo: "num", render: (r) => r.quantidadeConsultas },
    { id: "valor", titulo: "Valor", tipo: "num", render: (r) => <span className="font-semibold">{brl(r.valorTotalCentavos)}</span> },
    {
      id: "referencia",
      titulo: "Referência",
      secundaria: true,
      render: (r) => <span className="text-xs break-all">{r.referenciaPagamento ?? "—"}</span>,
    },
    { id: "status", titulo: "Situação", render: (r) => <ChipEstado estado={estadoRepasseCaptador(r.status)} /> },
    {
      id: "acoes",
      titulo: "Ações",
      render: (r) =>
        r.status === "aberto" ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ba-botao ba-botao-primario text-xs" onClick={(e) => { e.stopPropagation(); abrir(r); }}>
              Marcar como pago
            </button>
            <button
              type="button"
              className="ba-botao ba-botao-secundario text-xs"
              onClick={(e) => { e.stopPropagation(); abrir(r); setCancelando(true); }}
            >
              Cancelar lote
            </button>
          </div>
        ) : (
          <span className="text-xs ba-texto-2">
            {r.status === "pago" ? `Pago em ${dia(r.pagoEm)}` : `Cancelado em ${dia(r.canceladoEm)}`}
          </span>
        ),
    },
  ];

  const totalLivre = saldos.reduce((s, x) => s + x.saldoCentavos, 0);

  return (
    <TelaModulo
      titulo="Captadores"
      subtitulo={`${brl(totalLivre)} em comissões prontas para repasse`}
      icone={UserCheck}
      onAtualizar={() => void carregar()}
      atualizando={carregando}
      ferramentas={abas}
    >
      {erro ? (
        <EstadoErro mensagem={erro} onTentar={() => void carregar()} />
      ) : carregando && repasses.length === 0 && saldos.length === 0 ? (
        <Esqueleto variante="tabela" quantidade={4} rotulo="Carregando repasses…" />
      ) : (
        <div className="space-y-8">
          <section className="space-y-3" aria-labelledby="saldo-captadores">
            <h2 id="saldo-captadores" className="text-base font-semibold">Prontas para repasse</h2>
            {saldos.length === 0 ? (
              <p className="text-sm ba-texto-2">Nenhuma comissão confirmada aguardando repasse.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {saldos.map((s) => (
                  <article key={s.captadorId} className="ba-card space-y-3" data-denso="true">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{s.captadorNome}</p>
                        <p className="text-xs ba-texto-2 break-all">{pix(s.tipoChavePix, s.chavePix)}</p>
                      </div>
                      {s.captadorStatus !== "aprovado" ? <ChipEstado estado={estadoCaptador(s.captadorStatus)} /> : null}
                    </div>
                    <div>
                      <p className="ba-numero text-2xl">{brl(s.saldoCentavos)}</p>
                      <p className="text-xs ba-texto-2">{consultas(s.quantidadeConsultas)}</p>
                    </div>
                    {s.estornadoAposPagoCentavos > 0 ? (
                      <p className="ba-aviso text-xs" data-tom="atencao">
                        {brl(s.estornadoAposPagoCentavos)} estornados depois de pagos. Não é descontado automaticamente.
                      </p>
                    ) : null}
                    {s.saldoCentavos > 0 ? (
                      <button
                        type="button"
                        className="ba-botao ba-botao-primario"
                        disabled={salvando || !s.chavePix}
                        onClick={() => void gerar(s)}
                      >
                        Gerar repasse
                      </button>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3" aria-labelledby="lotes-captadores">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="lotes-captadores" className="text-base font-semibold">Repasses</h2>
              <div className="flex flex-wrap gap-2">
                {FILTROS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={filtro === f.id}
                    onClick={() => setFiltro(f.id)}
                    className={`ba-botao text-xs ${filtro === f.id ? "ba-botao-primario" : "ba-botao-secundario"}`}
                  >
                    {f.rotulo}
                  </button>
                ))}
              </div>
            </div>
            <TabelaAdmin
              rotulo="Repasses de captadores"
              colunas={colunas}
              linhas={repasses}
              chave={(r) => r.id}
              onAbrir={abrir}
              selecionada={aberto?.id ?? null}
              vazio={<EstadoVazio icone={Wallet} titulo="Nenhum repasse aqui" texto="Gere um repasse quando houver comissão pronta." />}
            />
          </section>
        </div>
      )}

      <SheetAdmin
        aberto={!!aberto}
        onFechar={() => setAberto(null)}
        titulo={aberto ? `Repasse de ${aberto.captadorNome}` : "Repasse"}
        descricao={aberto ? `${consultas(aberto.quantidadeConsultas)} · gerado em ${dia(aberto.criadoEm)}` : undefined}
        alteracoesPendentes={referencia.trim().length > 0 || observacao.trim().length > 0}
      >
        {aberto ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2">
              <p className="ba-numero text-3xl">{brl(aberto.valorTotalCentavos)}</p>
              <ChipEstado estado={estadoRepasseCaptador(aberto.status)} />
            </div>
            <div className="ba-card text-sm space-y-1" data-denso="true">
              <p className="break-all">{pix(aberto.tipoChavePix, aberto.chavePix)}</p>
              {aberto.referenciaPagamento ? <p className="ba-texto-2 break-all">Referência: {aberto.referenciaPagamento}</p> : null}
              {aberto.pagoEm ? (
                <p className="ba-texto-2">
                  Pago em {dia(aberto.pagoEm)}
                  {aberto.pagoPorNome ? ` por ${aberto.pagoPorNome}` : ""}
                </p>
              ) : null}
              {aberto.observacao ? <p className="ba-texto-2 break-words">{aberto.observacao}</p> : null}
            </div>

            {aberto.status === "aberto" ? (
              <div className="space-y-3">
                {cancelando ? (
                  <p className="text-sm">Cancelar este lote? As comissões voltam a ficar livres para outro repasse.</p>
                ) : (
                  <label className="block space-y-1 text-sm">
                    <span>Referência do PIX (ID da transação)</span>
                    <input
                      className="ba-entrada w-full"
                      value={referencia}
                      maxLength={200}
                      onChange={(e) => setReferencia(e.target.value)}
                    />
                  </label>
                )}
                <label className="block space-y-1 text-sm">
                  <span>Observação (opcional)</span>
                  <textarea
                    rows={2}
                    className="ba-entrada w-full min-h-[64px] py-2"
                    value={observacao}
                    maxLength={500}
                    onChange={(e) => setObservacao(e.target.value)}
                  />
                </label>
                {erroAcao ? <p role="alert" className="ba-aviso text-sm" data-tom="critico">{erroAcao}</p> : null}
                <div className="flex flex-wrap gap-2">
                  {cancelando ? (
                    <>
                      <button type="button" disabled={salvando} className="ba-botao ba-botao-perigo" onClick={() => void enviar("cancelar")}>
                        {salvando ? "Salvando…" : "Cancelar lote"}
                      </button>
                      <button type="button" disabled={salvando} className="ba-botao ba-botao-secundario" onClick={() => setCancelando(false)}>
                        Voltar
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" disabled={salvando} className="ba-botao ba-botao-primario" onClick={() => void enviar("marcar_pago")}>
                        {salvando ? "Salvando…" : "Marcar como pago"}
                      </button>
                      <button type="button" disabled={salvando} className="ba-botao ba-botao-secundario" onClick={() => setCancelando(true)}>
                        Cancelar lote
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </SheetAdmin>
    </TelaModulo>
  );
}
