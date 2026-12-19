"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { mascararCpfDigitacao } from "@/lib/cpf";
import {
  formatarDataBr,
  formatarReais,
  type ConsultaClinicaItem,
  type MedicoClinicaItem,
} from "./tipos";

function BadgePagamento({ c }: { c: ConsultaClinicaItem }) {
  if (c.status === "cancelada") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-muted text-muted-foreground">
        Cancelada
      </span>
    );
  }
  if (c.status === "concluida") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary">
        Concluída
      </span>
    );
  }
  if (c.pago) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden />
        Confirmada — sala liberada
      </span>
    );
  }
  if (c.cobranca === "stripe") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
        <Clock className="w-3.5 h-3.5" aria-hidden />
        Aguardando Stripe
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
      <Clock className="w-3.5 h-3.5" aria-hidden />
      Aguardando confirmação
    </span>
  );
}

export function AbaConsultas({
  medicos,
  onMutacao,
}: {
  medicos: MedicoClinicaItem[];
  onMutacao?: () => void;
}) {
  const [consultas, setConsultas] = useState<ConsultaClinicaItem[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [filtroData, setFiltroData] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [filtroMedico, setFiltroMedico] = useState("");
  const [acaoId, setAcaoId] = useState<string | null>(null);

  // Modal Nova teleconsulta
  const [modalAberto, setModalAberto] = useState(false);
  const [novoMedicoId, setNovoMedicoId] = useState("");
  const [novaData, setNovaData] = useState("");
  const [horariosLivres, setHorariosLivres] = useState<string[]>([]);
  const [carregandoHorarios, setCarregandoHorarios] = useState(false);
  const [diaBloqueado, setDiaBloqueado] = useState(false);
  const [novoHorario, setNovoHorario] = useState("");
  const [pacienteNome, setPacienteNome] = useState("");
  const [pacienteCpf, setPacienteCpf] = useState("");
  const [pacienteDn, setPacienteDn] = useState("");
  const [agendando, setAgendando] = useState(false);

  const medicosAtivos = medicos.filter((m) => m.ativo);

  const carregarConsultas = useCallback(async () => {
    setCarregando(true);
    try {
      const params = new URLSearchParams();
      if (filtroData) params.set("data", filtroData);
      if (filtroStatus) params.set("status", filtroStatus);
      if (filtroMedico) params.set("medicoId", filtroMedico);
      const q = params.toString();
      const res = await fetch(`/api/clinica/consultas${q ? `?${q}` : ""}`, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        consultas?: ConsultaClinicaItem[];
        erro?: string;
      };
      if (!res.ok) {
        toast.error(data.erro ?? "Não foi possível carregar as consultas.");
        return;
      }
      setConsultas(data.consultas ?? []);
    } catch {
      toast.error("Falha de conexão ao carregar consultas.");
    } finally {
      setCarregando(false);
    }
  }, [filtroData, filtroStatus, filtroMedico]);

  useEffect(() => {
    void carregarConsultas();
  }, [carregarConsultas]);

  useEffect(() => {
    if (!modalAberto || !novoMedicoId || !novaData) {
      setHorariosLivres([]);
      setDiaBloqueado(false);
      setNovoHorario("");
      return;
    }
    let cancelado = false;
    setCarregandoHorarios(true);
    setNovoHorario("");
    void fetch(
      `/api/clinica/medicos/${encodeURIComponent(novoMedicoId)}/horarios?data=${encodeURIComponent(novaData)}`,
      { cache: "no-store" },
    )
      .then((r) => r.json())
      .then((data: { horarios?: string[]; bloqueado?: boolean; erro?: string }) => {
        if (cancelado) return;
        setHorariosLivres(data.horarios ?? []);
        setDiaBloqueado(Boolean(data.bloqueado));
      })
      .catch(() => {
        if (!cancelado) setHorariosLivres([]);
      })
      .finally(() => {
        if (!cancelado) setCarregandoHorarios(false);
      });
    return () => {
      cancelado = true;
    };
  }, [modalAberto, novoMedicoId, novaData]);

  const confirmarPagamento = async (id: string) => {
    if (acaoId) return;
    setAcaoId(id);
    try {
      const res = await fetch(`/api/clinica/consultas/${encodeURIComponent(id)}/confirmar-pagamento`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        consulta?: ConsultaClinicaItem;
        erro?: string;
      };
      if (!res.ok) {
        toast.error(data.erro ?? "Não foi possível confirmar o pagamento.");
        return;
      }
      if (data.consulta) {
        setConsultas((prev) => prev.map((c) => (c.id === id ? data.consulta! : c)));
      }
      toast.success("Pagamento confirmado — sala liberada para a consulta.");
      onMutacao?.();
    } catch {
      toast.error("Falha de conexão ao confirmar pagamento.");
    } finally {
      setAcaoId(null);
    }
  };

  const cancelarConsulta = async (id: string) => {
    if (acaoId) return;
    setAcaoId(id);
    try {
      const res = await fetch(`/api/clinica/consultas/${encodeURIComponent(id)}/cancelar`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        consulta?: ConsultaClinicaItem;
        erro?: string;
      };
      if (!res.ok) {
        toast.error(data.erro ?? "Não foi possível cancelar a consulta.");
        return;
      }
      if (data.consulta) {
        setConsultas((prev) => prev.map((c) => (c.id === id ? data.consulta! : c)));
      }
      toast.success("Consulta cancelada e horário liberado.");
      onMutacao?.();
    } catch {
      toast.error("Falha de conexão ao cancelar consulta.");
    } finally {
      setAcaoId(null);
    }
  };

  const abrirModal = () => {
    setNovoMedicoId(medicosAtivos[0]?.medicoId ?? "");
    setNovaData(new Date().toISOString().slice(0, 10));
    setNovoHorario("");
    setPacienteNome("");
    setPacienteCpf("");
    setPacienteDn("");
    setModalAberto(true);
  };

  const agendar = async () => {
    if (agendando) return;
    if (!novoMedicoId || !novaData || !novoHorario) {
      toast.error("Selecione médico, data e horário.");
      return;
    }
    setAgendando(true);
    try {
      const res = await fetch("/api/clinica/consultas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          medicoId: novoMedicoId,
          data: novaData,
          horario: novoHorario,
          pacienteNome,
          pacienteCpf,
          pacienteDataNascimento: pacienteDn,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        consulta?: ConsultaClinicaItem;
        erro?: string;
      };
      if (!res.ok) {
        toast.error(data.erro ?? "Não foi possível agendar a teleconsulta.");
        return;
      }
      if (data.consulta) {
        setConsultas((prev) => [data.consulta!, ...prev]);
      }
      setModalAberto(false);
      toast.success("Teleconsulta agendada com sucesso.");
      onMutacao?.();
    } catch {
      toast.error("Falha de conexão ao agendar teleconsulta.");
    } finally {
      setAgendando(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Consultas e Agenda</h2>
          <p className="text-xs text-muted-foreground">
            Dados administrativos das teleconsultas agendadas pela clínica.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void carregarConsultas()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted/60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${carregando ? "animate-spin" : ""}`} aria-hidden />
            Atualizar
          </button>
          <button
            type="button"
            onClick={abrirModal}
            disabled={medicosAtivos.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-sm hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" aria-hidden />
            Nova teleconsulta
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-border bg-card p-3">
        <div className="space-y-1">
          <label htmlFor="filtro-data" className="text-[11px] font-semibold text-muted-foreground">
            Data
          </label>
          <input
            id="filtro-data"
            type="date"
            value={filtroData}
            onChange={(e) => setFiltroData(e.target.value)}
            className="h-9 w-full rounded-xl border border-border bg-background px-3 text-sm"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="filtro-medico" className="text-[11px] font-semibold text-muted-foreground">
            Médico
          </label>
          <select
            id="filtro-medico"
            value={filtroMedico}
            onChange={(e) => setFiltroMedico(e.target.value)}
            className="h-9 w-full rounded-xl border border-border bg-background px-3 text-sm"
          >
            <option value="">Todos os médicos</option>
            {medicos.map((m) => (
              <option key={m.medicoId} value={m.medicoId}>
                {m.nome} ({m.especialidade})
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="filtro-status" className="text-[11px] font-semibold text-muted-foreground">
            Status
          </label>
          <select
            id="filtro-status"
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value)}
            className="h-9 w-full rounded-xl border border-border bg-background px-3 text-sm"
          >
            <option value="">Todos</option>
            <option value="em_espera">Aguardando pagamento</option>
            <option value="confirmada">Confirmada</option>
            <option value="concluida">Concluída</option>
            <option value="cancelada">Cancelada</option>
          </select>
        </div>
      </div>

      {/* Listagem */}
      {carregando ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Carregando consultas…
        </div>
      ) : consultas.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-2">
          <Calendar className="w-8 h-8 text-muted-foreground mx-auto" aria-hidden />
          <p className="text-sm font-semibold">Nenhuma teleconsulta encontrada</p>
          <p className="text-xs text-muted-foreground">
            {medicosAtivos.length === 0
              ? "Cadastre ou vincule um médico na aba Médicos e Preços para começar a agendar."
              : "Clique em Nova teleconsulta para agendar o primeiro atendimento."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {consultas.map((c) => {
            const podeConfirmar =
              c.cobranca === "externa" && !c.pago && c.status !== "cancelada" && c.status !== "concluida";
            const podeCancelar = c.status !== "cancelada" && c.status !== "concluida";
            return (
              <div
                key={c.id}
                className="rounded-2xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold tabular-nums">
                      {formatarDataBr(c.data)} às {c.horario}
                    </span>
                    <BadgePagamento c={c} />
                  </div>
                  <p className="text-sm font-semibold truncate">{c.paciente.nome}</p>
                  <p className="text-xs text-muted-foreground">
                    CPF {c.paciente.cpfMascarado} · Nasc. {formatarDataBr(c.paciente.dataNascimento)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Dr(a). {c.medico.nome} ({c.medico.crm} · {c.medico.especialidade}) ·{" "}
                    <span className="font-semibold text-foreground">{formatarReais(c.valorCentavos)}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {podeConfirmar ? (
                    <button
                      type="button"
                      disabled={acaoId === c.id}
                      onClick={() => void confirmarPagamento(c.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden />
                      {acaoId === c.id ? "Confirmando…" : "Confirmar pagamento"}
                    </button>
                  ) : null}
                  {podeCancelar ? (
                    <button
                      type="button"
                      disabled={acaoId === c.id}
                      onClick={() => void cancelarConsulta(c.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden />
                      Cancelar
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Nova teleconsulta */}
      {modalAberto ? (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Nova teleconsulta"
        >
          <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-6 shadow-xl space-y-4 max-h-[90svh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Nova teleconsulta eletiva</h3>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                className="p-1.5 rounded-lg hover:bg-muted"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void agendar();
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="ag-medico" className="text-xs font-semibold text-muted-foreground">
                    Médico
                  </label>
                  <select
                    id="ag-medico"
                    value={novoMedicoId}
                    onChange={(e) => setNovoMedicoId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    required
                  >
                    <option value="">Selecione…</option>
                    {medicosAtivos.map((m) => (
                      <option key={m.medicoId} value={m.medicoId}>
                        {m.nome} · {formatarReais(m.valorEfetivoCentavos)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="ag-data" className="text-xs font-semibold text-muted-foreground">
                    Data
                  </label>
                  <input
                    id="ag-data"
                    type="date"
                    value={novaData}
                    onChange={(e) => setNovaData(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-muted-foreground block">
                  Horário disponível
                </span>
                {carregandoHorarios ? (
                  <p className="text-xs text-muted-foreground">Buscando horários livres…</p>
                ) : diaBloqueado ? (
                  <p className="text-xs text-destructive">Esta data está bloqueada na agenda do médico.</p>
                ) : horariosLivres.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nenhum horário livre para esta data.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {horariosLivres.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setNovoHorario(h)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold tabular-nums border transition-colors ${
                          novoHorario === h
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background border-border hover:bg-muted"
                        }`}
                      >
                        {h}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <hr className="border-border/60" />

              <div className="space-y-1">
                <label htmlFor="ag-nome" className="text-xs font-semibold text-muted-foreground">
                  Nome completo do paciente
                </label>
                <input
                  id="ag-nome"
                  type="text"
                  value={pacienteNome}
                  onChange={(e) => setPacienteNome(e.target.value)}
                  placeholder="Nome completo"
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="ag-cpf" className="text-xs font-semibold text-muted-foreground">
                    CPF do paciente
                  </label>
                  <input
                    id="ag-cpf"
                    type="text"
                    inputMode="numeric"
                    value={pacienteCpf}
                    onChange={(e) => setPacienteCpf(mascararCpfDigitacao(e.target.value))}
                    placeholder="000.000.000-00"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="ag-dn" className="text-xs font-semibold text-muted-foreground">
                    Data de nascimento
                  </label>
                  <input
                    id="ag-dn"
                    type="date"
                    value={pacienteDn}
                    onChange={(e) => setPacienteDn(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    required
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalAberto(false)}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={agendando || !novoHorario}
                  className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
                >
                  {agendando ? "Agendando…" : "Agendar teleconsulta"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
