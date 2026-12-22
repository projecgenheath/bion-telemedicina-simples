"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, Ban, PauseCircle, RotateCcw, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { TelaModulo } from "../ui/TelaModulo";
import { CampoBusca } from "../ui/CampoBusca";
import { TabelaAdmin, type ColunaAdmin } from "../ui/TabelaAdmin";
import { ChipEstado } from "../ui/ChipEstado";
import { EstadoErro, EstadoVazio, Esqueleto } from "../ui/Estados";
import { SheetAdmin } from "../ui/SheetAdmin";
import { estadoCaptador } from "../rotulos";
import { RepassesCaptadores } from "./RepassesCaptadores";
import {
  ehTipoChavePixCaptador,
  ROTULOS_TIPO_PIX_CAPTADOR,
  type AcaoAdminCaptador,
} from "@/lib/captadores-validacao";
import type { StatusPerfilCaptador } from "@/lib/captadores-modelo";

type FiltroStatus = "pendente" | "aprovado" | "rejeitado" | "suspenso" | "todos";

type CaptadorItem = {
  id: string;
  usuarioId: string;
  status: StatusPerfilCaptador;
  slug: string;
  nomeExibicao: string;
  email: string;
  telefoneContato: string | null;
  cpfMascarado: string;
  tipoChavePix: string | null;
  chavePix: string | null;
  motivoStatus: string | null;
  aprovadoPor: { id: string; nome: string } | null;
  aprovadoEm: string | null;
  rejeitadoEm: string | null;
  suspensoEm: string | null;
  criadoEm: string;
  atualizadoEm: string;
};

type Contadores = {
  pendente: number;
  aprovado: number;
  rejeitado: number;
  suspenso: number;
  total: number;
};

const CONTADORES_VAZIOS: Contadores = {
  pendente: 0,
  aprovado: 0,
  rejeitado: 0,
  suspenso: 0,
  total: 0,
};

function formatarDataHora(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CaptadoresModulo() {
  const [aba, setAba] = useState<"cadastros" | "repasses">("cadastros");
  const abas = (
    <div role="tablist" aria-label="Área de captadores" className="ba-abas">
      {(["cadastros", "repasses"] as const).map((id) => (
        <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)} className="ba-aba">
          {id === "cadastros" ? "Cadastros" : "Repasses"}
        </button>
      ))}
    </div>
  );
  return aba === "cadastros" ? <CadastrosCaptadores abas={abas} /> : <RepassesCaptadores abas={abas} />;
}

function CadastrosCaptadores({ abas }: { abas: ReactNode }) {
  const [captadores, setCaptadores] = useState<CaptadorItem[]>([]);
  const [contadores, setContadores] = useState<Contadores>(CONTADORES_VAZIOS);
  const [filtroStatus, setFiltroStatus] = useState<FiltroStatus>("pendente");
  const [busca, setBusca] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const [selecionado, setSelecionado] = useState<CaptadorItem | null>(null);
  const [acaoConfirmando, setAcaoConfirmando] = useState<AcaoAdminCaptador | null>(null);
  const [motivo, setMotivo] = useState("");
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const qs = new URLSearchParams();
      if (filtroStatus !== "todos") qs.set("status", filtroStatus);
      if (busca.trim()) qs.set("busca", busca.trim());
      const url = `/api/admin/captadores${qs.toString() ? `?${qs.toString()}` : ""}`;

      const res = await fetch(url, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        captadores?: CaptadorItem[];
        contadores?: Contadores;
        erro?: string;
      };
      if (!res.ok) {
        setErro(data.erro ?? "Não foi possível carregar os captadores.");
        return;
      }
      setCaptadores(data.captadores ?? []);
      if (data.contadores) setContadores(data.contadores);
    } catch {
      setErro("Falha de conexão ao carregar os captadores.");
    } finally {
      setCarregando(false);
    }
  }, [filtroStatus, busca]);

  useEffect(() => {
    const t = setTimeout(() => {
      void carregar();
    }, 150);
    return () => clearTimeout(t);
  }, [carregar]);

  const abrirDetalhe = (item: CaptadorItem) => {
    setSelecionado(item);
    setAcaoConfirmando(null);
    setMotivo("");
    setErroAcao(null);
  };

  const fecharDetalhe = () => {
    setSelecionado(null);
    setAcaoConfirmando(null);
    setMotivo("");
    setErroAcao(null);
  };

  const executarAcao = async (acao: AcaoAdminCaptador) => {
    if (!selecionado || salvando) return;
    setErroAcao(null);

    const precisaMotivo = acao === "rejeitar" || acao === "suspender";
    if (precisaMotivo && motivo.trim().length < 5) {
      setErroAcao("Informe um motivo com pelo menos 5 caracteres.");
      return;
    }

    setSalvando(true);
    try {
      const res = await fetch(`/api/admin/captadores/${encodeURIComponent(selecionado.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          acao,
          motivo: precisaMotivo ? motivo.trim() : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        captador?: CaptadorItem;
        erro?: string;
      };
      if (!res.ok) {
        setErroAcao(data.erro ?? "Não foi possível atualizar o status do captador.");
        return;
      }

      const rotuloSucesso: Record<AcaoAdminCaptador, string> = {
        aprovar: "Captador aprovado com sucesso.",
        rejeitar: "Cadastro rejeitado.",
        suspender: "Captador suspenso.",
        reativar: "Captador reativado com sucesso.",
      };
      toast.success(rotuloSucesso[acao]);

      if (data.captador) {
        setSelecionado(data.captador);
      }
      setAcaoConfirmando(null);
      setMotivo("");
      await carregar();
    } catch {
      setErroAcao("Falha de conexão ao salvar alteração.");
    } finally {
      setSalvando(false);
    }
  };

  const colunas: ColunaAdmin<CaptadorItem>[] = [
    {
      id: "nome",
      titulo: "Captador",
      render: (c) => (
        <div className="min-w-0">
          <p className="font-semibold truncate">{c.nomeExibicao}</p>
          <p className="text-xs ba-texto-2 truncate">{c.email}</p>
        </div>
      ),
    },
    {
      id: "slug",
      titulo: "Identificador",
      render: (c) => <span className="font-mono text-xs">@{c.slug}</span>,
    },
    {
      id: "contato",
      titulo: "Contato / CPF",
      secundaria: true,
      render: (c) => (
        <div className="text-xs">
          <p>{c.telefoneContato ?? "—"}</p>
          <p className="ba-texto-2">{c.cpfMascarado}</p>
        </div>
      ),
    },
    {
      id: "status",
      titulo: "Status",
      render: (c) => <ChipEstado estado={estadoCaptador(c.status)} />,
    },
    {
      id: "criadoEm",
      titulo: "Cadastrado em",
      secundaria: true,
      render: (c) => <span className="text-xs ba-texto-2">{formatarDataHora(c.criadoEm)}</span>,
    },
  ];

  const filtros: { id: FiltroStatus; rotulo: string; total: number; destaque?: boolean }[] = [
    { id: "pendente", rotulo: "Pendentes", total: contadores.pendente, destaque: true },
    { id: "aprovado", rotulo: "Aprovados", total: contadores.aprovado },
    { id: "suspenso", rotulo: "Suspensos", total: contadores.suspenso },
    { id: "rejeitado", rotulo: "Rejeitados", total: contadores.rejeitado },
    { id: "todos", rotulo: "Todos", total: contadores.total },
  ];

  const tipoPixSel =
    selecionado?.tipoChavePix && ehTipoChavePixCaptador(selecionado.tipoChavePix)
      ? ROTULOS_TIPO_PIX_CAPTADOR[selecionado.tipoChavePix]
      : selecionado?.tipoChavePix;

  return (
    <TelaModulo
      titulo="Captadores"
      subtitulo={`${contadores.pendente} pendente(s) · ${contadores.aprovado} aprovado(s) · ${contadores.total} no total`}
      icone={UserCheck}
      onAtualizar={() => void carregar()}
      atualizando={carregando}
      ferramentas={
        <div className="w-full space-y-3">
        {abas}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrar captadores por status">
            {filtros.map((f) => {
              const ativo = filtroStatus === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={ativo}
                  onClick={() => setFiltroStatus(f.id)}
                  className={`ba-botao text-xs ${ativo ? "ba-botao-primario" : "ba-botao-secundario"}`}
                >
                  <span>{f.rotulo}</span>
                  <span
                    className={`ml-1 inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                      f.destaque && f.total > 0 && !ativo
                        ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                        : "bg-black/10 dark:bg-white/10"
                    }`}
                  >
                    {f.total}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="w-full lg:w-80">
            <CampoBusca
              valor={busca}
              onChange={setBusca}
              dica="Buscar por nome, e-mail ou slug"
              rotulo="Buscar captadores"
            />
          </div>
        </div>
        </div>
      }
    >
      {erro ? (
        <EstadoErro mensagem={erro} onTentar={() => void carregar()} />
      ) : carregando && captadores.length === 0 ? (
        <Esqueleto variante="tabela" quantidade={5} rotulo="Carregando captadores…" />
      ) : (
        <TabelaAdmin
          rotulo="Lista de captadores"
          colunas={colunas}
          linhas={captadores}
          chave={(c) => c.id}
          onAbrir={abrirDetalhe}
          selecionada={selecionado?.id ?? null}
          vazio={
            <EstadoVazio
              icone={UserCheck}
              titulo={
                filtroStatus === "pendente"
                  ? "Nenhum captador pendente de aprovação"
                  : "Nenhum captador encontrado"
              }
              texto={
                busca.trim()
                  ? "Tente ajustar o termo de busca ou trocar o filtro de status."
                  : "Os novos cadastros de captadores aparecerão aqui para aprovação."
              }
            />
          }
        />
      )}

      <SheetAdmin
        aberto={!!selecionado}
        onFechar={fecharDetalhe}
        titulo={selecionado ? selecionado.nomeExibicao : "Detalhes do captador"}
        descricao={selecionado ? `@${selecionado.slug} · ${selecionado.email}` : undefined}
        alteracoesPendentes={!!acaoConfirmando && motivo.trim().length > 0}
      >
        {selecionado ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2">
              <ChipEstado estado={estadoCaptador(selecionado.status)} />
              <span className="text-xs ba-texto-2">
                Cadastrado em {formatarDataHora(selecionado.criadoEm)}
              </span>
            </div>

            <div className="ba-card space-y-3" data-denso="true">
              <h3 className="text-xs font-bold uppercase tracking-wide ba-texto-2">
                Dados cadastrais
              </h3>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs ba-texto-2">Nome de exibição</dt>
                  <dd className="font-medium">{selecionado.nomeExibicao}</dd>
                </div>
                <div>
                  <dt className="text-xs ba-texto-2">Identificador (slug)</dt>
                  <dd className="font-mono text-xs mt-0.5">@{selecionado.slug}</dd>
                </div>
                <div>
                  <dt className="text-xs ba-texto-2">E-mail</dt>
                  <dd className="break-all">{selecionado.email}</dd>
                </div>
                <div>
                  <dt className="text-xs ba-texto-2">Telefone</dt>
                  <dd>{selecionado.telefoneContato ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs ba-texto-2">CPF (LGPD)</dt>
                  <dd>{selecionado.cpfMascarado}</dd>
                </div>
                <div>
                  <dt className="text-xs ba-texto-2">PIX para repasse manual</dt>
                  <dd className="break-all">
                    {selecionado.chavePix
                      ? `${tipoPixSel}: ${selecionado.chavePix}`
                      : "Não informado"}
                  </dd>
                </div>
              </dl>
            </div>

            {(selecionado.aprovadoEm || selecionado.rejeitadoEm || selecionado.suspensoEm || selecionado.motivoStatus) ? (
              <div className="ba-card space-y-2 text-sm" data-denso="true">
                <h3 className="text-xs font-bold uppercase tracking-wide ba-texto-2">Histórico</h3>
                {selecionado.aprovadoEm ? (
                  <p className="text-xs ba-texto-2">
                    Aprovado em {formatarDataHora(selecionado.aprovadoEm)}
                    {selecionado.aprovadoPor ? ` por ${selecionado.aprovadoPor.nome}` : ""}
                  </p>
                ) : null}
                {selecionado.rejeitadoEm ? (
                  <p className="text-xs ba-texto-2">
                    Rejeitado em {formatarDataHora(selecionado.rejeitadoEm)}
                  </p>
                ) : null}
                {selecionado.suspensoEm ? (
                  <p className="text-xs ba-texto-2">
                    Suspenso em {formatarDataHora(selecionado.suspensoEm)}
                  </p>
                ) : null}
                {selecionado.motivoStatus ? (
                  <div className="pt-1">
                    <p className="text-xs font-semibold">Motivo registrado:</p>
                    <p className="text-sm">{selecionado.motivoStatus}</p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {erroAcao ? (
              <div className="ba-aviso" data-tom="critico" role="alert">
                {erroAcao}
              </div>
            ) : null}

            <div className="ba-card space-y-3" data-denso="true">
              <h3 className="text-xs font-bold uppercase tracking-wide ba-texto-2">Ações</h3>

              {!acaoConfirmando ? (
                <div className="flex flex-wrap gap-2">
                  {selecionado.status === "pendente" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setErroAcao(null);
                          setAcaoConfirmando("aprovar");
                        }}
                        className="ba-botao ba-botao-primario"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden />
                        Aprovar captador
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setErroAcao(null);
                          setMotivo("");
                          setAcaoConfirmando("rejeitar");
                        }}
                        className="ba-botao ba-botao-secundario text-destructive"
                      >
                        <Ban className="w-4 h-4" aria-hidden />
                        Rejeitar
                      </button>
                    </>
                  ) : null}

                  {selecionado.status === "aprovado" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setErroAcao(null);
                        setMotivo("");
                        setAcaoConfirmando("suspender");
                      }}
                      className="ba-botao ba-botao-secundario text-destructive"
                    >
                      <PauseCircle className="w-4 h-4" aria-hidden />
                      Suspender acesso
                    </button>
                  ) : null}

                  {selecionado.status === "suspenso" || selecionado.status === "rejeitado" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setErroAcao(null);
                        setAcaoConfirmando("reativar");
                      }}
                      className="ba-botao ba-botao-primario"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden />
                      Reativar captador
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm font-medium">
                    {acaoConfirmando === "aprovar"
                      ? `Confirmar aprovação de ${selecionado.nomeExibicao}?`
                      : acaoConfirmando === "reativar"
                        ? `Confirmar reativação de ${selecionado.nomeExibicao}?`
                        : acaoConfirmando === "rejeitar"
                          ? `Informe o motivo da rejeição de ${selecionado.nomeExibicao}:`
                          : `Informe o motivo da suspensão de ${selecionado.nomeExibicao}:`}
                  </p>

                  {acaoConfirmando === "rejeitar" || acaoConfirmando === "suspender" ? (
                    <textarea
                      rows={3}
                      value={motivo}
                      onChange={(e) => setMotivo(e.target.value)}
                      placeholder="Descreva o motivo (mínimo 5 caracteres)…"
                      maxLength={500}
                      className="ba-entrada w-full min-h-[84px] py-2"
                    />
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={salvando}
                      onClick={() => void executarAcao(acaoConfirmando)}
                      className="ba-botao ba-botao-primario"
                    >
                      {salvando ? "Salvando…" : "Confirmar"}
                    </button>
                    <button
                      type="button"
                      disabled={salvando}
                      onClick={() => {
                        setAcaoConfirmando(null);
                        setMotivo("");
                        setErroAcao(null);
                      }}
                      className="ba-botao ba-botao-secundario"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </SheetAdmin>
    </TelaModulo>
  );
}
