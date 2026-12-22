"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Clock,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldOff,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { mascararCpfDigitacao } from "@/lib/cpf";
import { mascararTelefoneDigitacao } from "@/lib/telefone";
import type { ComprovanteConsultaDTO, StatusAcessoConsulta } from "@/lib/acesso-consulta";
import { ComprovanteQrModal } from "@/components/bion/clinica/ComprovanteQrModal";
import { ComissoesCaptador } from "@/components/bion/captador/ComissoesCaptador";
import type { ConsultaCaptadorDTO } from "@/lib/captador-agendamento";

type MedicoCaptador = {
  id: string;
  nome: string;
  crm: string;
  especialidade: string;
  valorCentavos: number;
  agenda: { data: string; horarios: string[] }[];
};

type ResumoCaptador = {
  agendamentos: number;
  carteiraAtivos: number;
  carteiraReservados: number;
  comissaoPrevistaCentavos: number;
  comissaoConfirmadaCentavos: number;
  comissaoPagaCentavos: number;
};

const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function dataBr(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function diaSemanaBr(iso: string): string {
  const [a, m, d] = iso.split("-").map(Number);
  return ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}

const ROTULO_PAGAMENTO: Record<ConsultaCaptadorDTO["pagamento"], { txt: string; cls: string }> = {
  aguardando_pagamento: { txt: "Aguardando pagamento", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  pago: { txt: "Pago", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  cancelada: { txt: "Cancelada", cls: "bg-muted text-muted-foreground" },
};

const ROTULO_VINCULO: Record<ConsultaCaptadorDTO["vinculo"]["status"], string> = {
  reservado: "Reservado",
  ativo: "Ativo (12 meses)",
  expirado: "Expirado",
  cancelado: "Cancelado",
  sem_vinculo: "Sem vínculo",
};

const ROTULO_LINK: Record<StatusAcessoConsulta, string> = {
  ativo: "Link ativo",
  expirado: "Link expirado",
  revogado: "Link revogado",
  bloqueado: "Link bloqueado",
  sem_link: "Sem link",
};

const ROTULO_STATUS_CONSULTA: Record<string, string> = {
  em_espera: "Agendada",
  confirmada: "Confirmada",
  concluida: "Concluída",
  cancelada: "Cancelada",
  falta_paciente: "Falta do paciente",
  aguardando_reagendamento: "Aguardando reagendamento",
};

/**
 * Painel completo do captador APROVADO (PR 4). Página exclusiva do captador
 * logado: só ele agenda pacientes por aqui (não é link público).
 * Mostra apenas dados administrativos — nenhum dado clínico nem CPF completo.
 */
export function AgendaCaptador() {
  const [aba, setAba] = useState<"novo" | "lista" | "comissoes">("novo");
  const [resumo, setResumo] = useState<ResumoCaptador | null>(null);
  const [comprovante, setComprovante] = useState<ComprovanteConsultaDTO | null>(null);
  const [versaoLista, setVersaoLista] = useState(0);

  const carregarResumo = useCallback(async () => {
    try {
      const res = await fetch("/api/captador/consultas", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { resumo?: ResumoCaptador };
      if (res.ok && data.resumo) setResumo(data.resumo);
    } catch {
      /* resumo é só informativo */
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void carregarResumo(), 0);
    return () => clearTimeout(t);
  }, [carregarResumo, versaoLista]);

  return (
    <div className="space-y-6">
      {/* Resumo rápido */}
      <section aria-label="Resumo" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <CartaoResumo icone={<ClipboardList className="h-4 w-4" aria-hidden />} rotulo="Agendamentos feitos" valor={resumo ? String(resumo.agendamentos) : "—"} />
        <CartaoResumo icone={<Users className="h-4 w-4" aria-hidden />} rotulo="Carteira ativa (12 meses)" valor={resumo ? String(resumo.carteiraAtivos) : "—"} />
        <CartaoResumo icone={<Clock className="h-4 w-4" aria-hidden />} rotulo="Pacientes reservados" valor={resumo ? String(resumo.carteiraReservados) : "—"} />
        <CartaoResumo
          icone={<Wallet className="h-4 w-4" aria-hidden />}
          rotulo="Comissão a receber"
          valor={resumo ? reais(resumo.comissaoConfirmadaCentavos) : "—"}
        />
      </section>
      <p className="text-xs text-muted-foreground -mt-3">
        A comissão de 7,5% entra quando o pagamento é confirmado.
        {resumo && resumo.comissaoPrevistaCentavos > 0
          ? ` Consultas ainda não pagas podem somar mais ${reais(resumo.comissaoPrevistaCentavos)}.`
          : ""}
      </p>

      {/* Abas */}
      <div role="tablist" aria-label="Área do captador" className="flex w-full flex-wrap rounded-2xl border border-border bg-card p-1 sm:inline-flex sm:w-auto">
        <button
          role="tab"
          type="button"
          aria-selected={aba === "novo"}
          onClick={() => setAba("novo")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${aba === "novo" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          <CalendarPlus className="h-4 w-4" aria-hidden />
          Novo Agendamento
        </button>
        <button
          role="tab"
          type="button"
          aria-selected={aba === "lista"}
          onClick={() => setAba("lista")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${aba === "lista" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          <ClipboardList className="h-4 w-4" aria-hidden />
          Meus Agendamentos
        </button>
        <button
          role="tab"
          type="button"
          aria-selected={aba === "comissoes"}
          onClick={() => setAba("comissoes")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${aba === "comissoes" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          <Wallet className="h-4 w-4" aria-hidden />
          Comissões e Repasses
        </button>
      </div>

      {aba === "novo" ? (
        <NovoAgendamento
          onAgendado={(c) => {
            setComprovante(c);
            setVersaoLista((v) => v + 1);
          }}
        />
      ) : aba === "comissoes" ? (
        <ComissoesCaptador />
      ) : (
        <MeusAgendamentos versao={versaoLista} onComprovante={setComprovante} onMudou={() => setVersaoLista((v) => v + 1)} />
      )}

      {comprovante ? (
        <ComprovanteQrModal comprovante={comprovante} onFechar={() => setComprovante(null)} emissorRevogacao="captador ou pela BION" />
      ) : null}
    </div>
  );
}

function CartaoResumo({ icone, rotulo, valor }: { icone: React.ReactNode; rotulo: string; valor: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 space-y-1">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icone}
        <span>{rotulo}</span>
      </div>
      <p className="text-xl font-bold tabular-nums">{valor}</p>
    </div>
  );
}

function NovoAgendamento({ onAgendado }: { onAgendado: (c: ComprovanteConsultaDTO) => void }) {
  const [medicos, setMedicos] = useState<MedicoCaptador[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [medicoId, setMedicoId] = useState("");
  const [data, setData] = useState("");
  const [horario, setHorario] = useState("");
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [nascimento, setNascimento] = useState("");
  const [telefone, setTelefone] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregarMedicos = useCallback(async () => {
    setCarregando(true);
    setErroCarga(null);
    try {
      const res = await fetch("/api/captador/medicos", { cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as { medicos?: MedicoCaptador[]; erro?: string };
      if (!res.ok) {
        setErroCarga(d.erro ?? "Não foi possível carregar os médicos.");
        return;
      }
      setMedicos(d.medicos ?? []);
    } catch {
      setErroCarga("Falha de conexão ao carregar os médicos.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void carregarMedicos(), 0);
    return () => clearTimeout(t);
  }, [carregarMedicos]);

  const medico = useMemo(() => medicos.find((m) => m.id === medicoId) ?? null, [medicos, medicoId]);
  const diaAgenda = medico?.agenda.find((a) => a.data === data) ?? null;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (!medicoId || !data || !horario) {
      setErro("Escolha o médico, a data e o horário.");
      return;
    }
    setEnviando(true);
    try {
      const res = await fetch("/api/captador/consultas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ medicoId, data, horario, nomeCompleto: nome, cpf, dataNascimento: nascimento, telefone }),
      });
      const d = (await res.json().catch(() => ({}))) as { comprovante?: ComprovanteConsultaDTO; erro?: string };
      if (!res.ok || !d.comprovante) {
        setErro(d.erro ?? "Não foi possível agendar.");
        if (res.status === 409) void carregarMedicos();
        return;
      }
      toast.success("Agendamento criado. Entregue o QR Code ou link ao paciente.");
      setNome("");
      setCpf("");
      setNascimento("");
      setTelefone("");
      setHorario("");
      onAgendado(d.comprovante);
      void carregarMedicos();
    } catch {
      setErro("Falha de conexão ao agendar.");
    } finally {
      setEnviando(false);
    }
  };

  const campo = "h-10 w-full rounded-xl border border-border bg-background px-3 text-sm";

  return (
    <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Novo agendamento</h2>
          <p className="text-sm text-muted-foreground">
            Escolha um médico ativo, o horário e informe só os dados básicos do paciente. Não registre queixas nem dados de saúde.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void carregarMedicos()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-semibold hover:bg-muted/60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${carregando ? "animate-spin" : ""}`} aria-hidden />
          Atualizar
        </button>
      </div>

      {erroCarga ? <p role="alert" className="text-sm text-destructive">{erroCarga}</p> : null}

      <form onSubmit={(e) => void enviar(e)} className="space-y-5">
        {/* Médicos */}
        <div className="space-y-2">
          <p className="text-sm font-semibold">1. Médico</p>
          {carregando && medicos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Carregando médicos…</p>
          ) : medicos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum médico ativo disponível no momento.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
              {medicos.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={medicoId === m.id}
                  onClick={() => {
                    setMedicoId(m.id);
                    setData(m.agenda[0]?.data ?? "");
                    setHorario("");
                  }}
                  className={`text-left rounded-2xl border p-3 transition ${medicoId === m.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40"}`}
                >
                  <p className="font-semibold text-sm">{m.nome}</p>
                  <p className="text-xs text-muted-foreground">
                    {m.especialidade || "Clínica geral"}
                    {m.crm ? ` · ${m.crm}` : ""}
                  </p>
                  <p className="text-xs font-semibold mt-1">
                    {reais(m.valorCentavos)} · {m.agenda.length ? `${m.agenda.length} dia(s) com horário` : "sem horários nos próximos 14 dias"}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Data e horário */}
        {medico ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold">2. Data e horário (Brasília)</p>
            {medico.agenda.length === 0 ? (
              <p className="text-sm text-muted-foreground">Este médico não tem horários livres nos próximos 14 dias.</p>
            ) : (
              <>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {medico.agenda.map((a) => (
                    <button
                      key={a.data}
                      type="button"
                      aria-pressed={data === a.data}
                      onClick={() => {
                        setData(a.data);
                        setHorario("");
                      }}
                      className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold ${data === a.data ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/40"}`}
                    >
                      {diaSemanaBr(a.data)} {dataBr(a.data).slice(0, 5)}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(diaAgenda?.horarios ?? []).map((h) => (
                    <button
                      key={h}
                      type="button"
                      aria-pressed={horario === h}
                      onClick={() => setHorario(h)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums ${horario === h ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/40"}`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* Paciente */}
        <div className="space-y-2">
          <p className="text-sm font-semibold">3. Dados do paciente</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-semibold text-muted-foreground sm:col-span-2">
              Nome completo
              <input className={campo} value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoComplete="off" required />
            </label>
            <label className="space-y-1 text-xs font-semibold text-muted-foreground">
              CPF
              <input className={campo} value={cpf} onChange={(e) => setCpf(mascararCpfDigitacao(e.target.value))} inputMode="numeric" autoComplete="off" required />
            </label>
            <label className="space-y-1 text-xs font-semibold text-muted-foreground">
              Data de nascimento
              <input className={campo} type="date" value={nascimento} onChange={(e) => setNascimento(e.target.value)} required />
            </label>
            <label className="space-y-1 text-xs font-semibold text-muted-foreground">
              Telefone (opcional)
              <input className={campo} value={telefone} onChange={(e) => setTelefone(mascararTelefoneDigitacao(e.target.value))} inputMode="tel" autoComplete="off" />
            </label>
          </div>
        </div>

        {erro ? (
          <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {erro}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={enviando || !medicoId || !data || !horario}
          className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50"
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          {enviando ? "Agendando…" : "Confirmar agendamento"}
        </button>
        <p className="text-xs text-muted-foreground">
          Depois de confirmar, o paciente recebe o QR Code/link para pagar e entrar na consulta com CPF e data de nascimento.
        </p>
      </form>
    </section>
  );
}

function MeusAgendamentos({
  versao,
  onComprovante,
  onMudou,
}: {
  versao: number;
  onComprovante: (c: ComprovanteConsultaDTO) => void;
  onMudou: () => void;
}) {
  const [consultas, setConsultas] = useState<ConsultaCaptadorDTO[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [filtroData, setFiltroData] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [acaoId, setAcaoId] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const q = new URLSearchParams();
      if (buscaAplicada) q.set("busca", buscaAplicada);
      if (filtroData) q.set("data", filtroData);
      if (filtroStatus) q.set("status", filtroStatus);
      const res = await fetch(`/api/captador/consultas?${q.toString()}`, { cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as { consultas?: ConsultaCaptadorDTO[]; erro?: string };
      if (!res.ok) {
        setErro(d.erro ?? "Não foi possível carregar seus agendamentos.");
        return;
      }
      setConsultas(d.consultas ?? []);
    } catch {
      setErro("Falha de conexão ao carregar seus agendamentos.");
    } finally {
      setCarregando(false);
    }
  }, [buscaAplicada, filtroData, filtroStatus]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 0);
    return () => clearTimeout(t);
  }, [carregar, versao]);

  const reemitir = async (c: ConsultaCaptadorDTO) => {
    setAcaoId(c.id);
    try {
      const res = await fetch(`/api/captador/consultas/${encodeURIComponent(c.id)}/link/reemitir`, { method: "POST", cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as { comprovante?: ComprovanteConsultaDTO; erro?: string };
      if (!res.ok || !d.comprovante) {
        toast.error(d.erro ?? "Não foi possível reemitir o link.");
        return;
      }
      toast.success("Novo link gerado. O link anterior deixou de valer.");
      onComprovante(d.comprovante);
      onMudou();
    } catch {
      toast.error("Falha de conexão.");
    } finally {
      setAcaoId(null);
    }
  };

  const revogar = async (c: ConsultaCaptadorDTO) => {
    if (!window.confirm("Revogar o link/QR Code desta consulta? O paciente não conseguirá mais usá-lo.")) return;
    setAcaoId(c.id);
    try {
      const res = await fetch(`/api/captador/consultas/${encodeURIComponent(c.id)}/link/revogar`, { method: "POST", cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as { erro?: string };
      if (!res.ok) {
        toast.error(d.erro ?? "Não foi possível revogar o link.");
        return;
      }
      toast.success("Link revogado.");
      onMudou();
    } catch {
      toast.error("Falha de conexão.");
    } finally {
      setAcaoId(null);
    }
  };

  const campo = "h-9 w-full rounded-xl border border-border bg-background px-3 text-sm";

  return (
    <section className="rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Meus agendamentos</h2>
        <button
          type="button"
          onClick={() => void carregar()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-semibold hover:bg-muted/60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${carregando ? "animate-spin" : ""}`} aria-hidden />
          Atualizar
        </button>
      </div>

      <form
        className="grid grid-cols-1 sm:grid-cols-4 gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setBuscaAplicada(busca.trim());
        }}
      >
        <label className="space-y-1 text-[11px] font-semibold text-muted-foreground sm:col-span-2">
          Buscar paciente pelo nome
          <div className="flex gap-2">
            <input className={campo} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome do paciente" />
            <button type="submit" aria-label="Buscar" className="rounded-xl border border-border px-3 hover:bg-muted/60">
              <Search className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </label>
        <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">
          Data
          <input type="date" className={campo} value={filtroData} onChange={(e) => setFiltroData(e.target.value)} />
        </label>
        <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">
          Status
          <select className={campo} value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
            <option value="">Todos</option>
            <option value="em_espera">Agendada</option>
            <option value="confirmada">Confirmada</option>
            <option value="concluida">Concluída</option>
            <option value="cancelada">Cancelada</option>
          </select>
        </label>
      </form>

      {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
      {!carregando && !erro && consultas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum agendamento encontrado.</p>
      ) : null}

      <ul className="space-y-3">
        {consultas.map((c) => {
          const pag = ROTULO_PAGAMENTO[c.pagamento];
          const linkAtivo = c.acesso.status === "ativo";
          return (
            <li key={c.id} className="rounded-2xl border border-border p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{c.paciente.nome}</p>
                  <p className="text-xs text-muted-foreground">CPF {c.paciente.cpfFinal}</p>
                </div>
                <div className="text-sm sm:text-right">
                  <p className="font-semibold tabular-nums">
                    {dataBr(c.data)} às {c.horario}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {c.medico.nome} · {c.medico.especialidade}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                <span className="rounded-full bg-muted px-2 py-0.5">{ROTULO_STATUS_CONSULTA[c.status] ?? c.status}</span>
                <span className={`rounded-full px-2 py-0.5 ${pag.cls}`}>{pag.txt}</span>
                <span className="rounded-full bg-muted px-2 py-0.5">Vínculo: {ROTULO_VINCULO[c.vinculo.status]}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5">
                  <QrCode className="h-3 w-3" aria-hidden />
                  {ROTULO_LINK[c.acesso.status]}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={acaoId === c.id || c.status === "cancelada"}
                  onClick={() => void reemitir(c)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted/60 disabled:opacity-50"
                  title={linkAtivo ? "Gera um novo link/QR Code (o atual deixa de valer) e abre o comprovante" : "Gera um novo link/QR Code e abre o comprovante"}
                >
                  {linkAtivo ? <QrCode className="h-3.5 w-3.5" aria-hidden /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden />}
                  {linkAtivo ? "QR Code / Reemitir link" : "Reemitir link"}
                </button>
                <button
                  type="button"
                  disabled={acaoId === c.id || !linkAtivo}
                  onClick={() => void revogar(c)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50"
                >
                  <ShieldOff className="h-3.5 w-3.5" aria-hidden />
                  Revogar link
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        Por segurança, o link/QR Code só aparece na hora em que é gerado ou reemitido. Se precisar mostrar de novo, use “Reemitir link”.
      </p>
    </section>
  );
}
