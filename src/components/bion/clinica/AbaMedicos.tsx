"use client";

import { useState } from "react";
import {
  CalendarOff,
  Check,
  Copy,
  KeyRound,
  Plus,
  Save,
  Stethoscope,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  DIAS_SEMANA_CURTOS,
  formatarDataBr,
  formatarReais,
  type MedicoClinicaItem,
} from "./tipos";

export function AbaMedicos({
  medicos,
  carregando,
  onRecarregar,
}: {
  medicos: MedicoClinicaItem[];
  carregando: boolean;
  onRecarregar: () => void;
}) {
  // Cadastro / vínculo
  const [modalAberto, setModalAberto] = useState(false);
  const [modo, setModo] = useState<"criar" | "vincular">("criar");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [crm, setCrm] = useState("");
  const [especialidade, setEspecialidade] = useState("");
  const [precoReais, setPrecoReais] = useState("150");
  const [salvandoNovo, setSalvandoNovo] = useState(false);
  const [credenciais, setCredenciais] = useState<{ email: string; senhaTemporaria: string; nome: string } | null>(null);
  const [copiado, setCopiado] = useState(false);

  // Edição de médico / agenda
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [editAtivo, setEditAtivo] = useState(true);
  const [editPrecoReais, setEditPrecoReais] = useState("150");
  const [editDias, setEditDias] = useState<number[]>([]);
  const [editHorariosTexto, setEditHorariosTexto] = useState("");
  const [salvandoEdit, setSalvandoEdit] = useState(false);
  const [novoBloqueioDia, setNovoBloqueioDia] = useState("");
  const [novoBloqueioMotivo, setNovoBloqueioMotivo] = useState("");
  const [salvandoBloqueio, setSalvandoBloqueio] = useState(false);

  const abrirCadastro = () => {
    setModo("criar");
    setNome("");
    setEmail("");
    setCrm("");
    setEspecialidade("");
    setPrecoReais("150");
    setCredenciais(null);
    setCopiado(false);
    setModalAberto(true);
  };

  const abrirEdicao = (m: MedicoClinicaItem) => {
    if (editandoId === m.medicoId) {
      setEditandoId(null);
      return;
    }
    setEditandoId(m.medicoId);
    setEditAtivo(m.ativo);
    setEditPrecoReais(String((m.valorEfetivoCentavos / 100).toFixed(2)).replace(/\.00$/, ""));
    setEditDias(m.diasAtendimento);
    setEditHorariosTexto(m.grade.padrao.join(", "));
    setNovoBloqueioDia("");
    setNovoBloqueioMotivo("");
  };

  const submeterNovo = async () => {
    if (salvandoNovo) return;
    const valorNum = Number(precoReais.replace(",", "."));
    if (!Number.isFinite(valorNum) || valorNum < 0) {
      toast.error("Informe um preço válido em reais.");
      return;
    }
    const valorCentavos = Math.round(valorNum * 100);
    setSalvandoNovo(true);
    try {
      const res = await fetch("/api/clinica/medicos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          modo === "vincular"
            ? { modo: "vincular", email, valorCentavos }
            : { modo: "criar", nome, email, crm, especialidade, valorCentavos },
        ),
      });
      const data = (await res.json().catch(() => ({}))) as {
        erro?: string;
        vinculado?: boolean;
        credenciais?: { email: string; senhaTemporaria: string };
      };
      if (!res.ok) {
        toast.error(data.erro ?? "Não foi possível salvar o médico.");
        return;
      }
      onRecarregar();
      if (data.credenciais) {
        setCredenciais({ ...data.credenciais, nome });
        toast.success("Médico cadastrado e ativado direto na clínica.");
      } else {
        setModalAberto(false);
        toast.success("Médico vinculado à clínica com sucesso.");
      }
    } catch {
      toast.error("Falha de conexão ao salvar médico.");
    } finally {
      setSalvandoNovo(false);
    }
  };

  const salvarEdicao = async (medicoId: string) => {
    if (salvandoEdit) return;
    const valorNum = Number(editPrecoReais.replace(",", "."));
    if (!Number.isFinite(valorNum) || valorNum < 0) {
      toast.error("Informe um preço válido.");
      return;
    }
    const horariosLista = editHorariosTexto
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    setSalvandoEdit(true);
    try {
      const res = await fetch(`/api/clinica/medicos/${encodeURIComponent(medicoId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ativo: editAtivo,
          valorCentavos: Math.round(valorNum * 100),
          diasAtendimento: editDias,
          horariosDisponiveis: horariosLista,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { erro?: string };
      if (!res.ok) {
        toast.error(data.erro ?? "Não foi possível atualizar o médico.");
        return;
      }
      toast.success("Preço e agenda atualizados.");
      onRecarregar();
    } catch {
      toast.error("Falha de conexão ao salvar alterações.");
    } finally {
      setSalvandoEdit(false);
    }
  };

  const adicionarBloqueio = async (medicoId: string) => {
    if (salvandoBloqueio || !novoBloqueioDia) return;
    setSalvandoBloqueio(true);
    try {
      const res = await fetch(`/api/clinica/medicos/${encodeURIComponent(medicoId)}/bloqueios`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dia: novoBloqueioDia, motivo: novoBloqueioMotivo }),
      });
      const data = (await res.json().catch(() => ({}))) as { erro?: string };
      if (!res.ok) {
        toast.error(data.erro ?? "Não foi possível bloquear a data.");
        return;
      }
      setNovoBloqueioDia("");
      setNovoBloqueioMotivo("");
      toast.success("Data bloqueada na agenda do médico.");
      onRecarregar();
    } catch {
      toast.error("Falha de conexão ao bloquear data.");
    } finally {
      setSalvandoBloqueio(false);
    }
  };

  const removerBloqueio = async (medicoId: string, dia: string) => {
    try {
      const res = await fetch(
        `/api/clinica/medicos/${encodeURIComponent(medicoId)}/bloqueios?dia=${encodeURIComponent(dia)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        toast.error("Não foi possível remover o bloqueio.");
        return;
      }
      toast.success("Bloqueio removido.");
      onRecarregar();
    } catch {
      toast.error("Falha de conexão ao remover bloqueio.");
    }
  };

  const toggleDia = (dia: number) => {
    setEditDias((prev) =>
      prev.includes(dia) ? prev.filter((d) => d !== dia) : [...prev, dia].sort((a, b) => a - b),
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Médicos, Preços e Agenda</h2>
          <p className="text-xs text-muted-foreground">
            Médicos cadastrados aqui já ficam ativos direto para atendimento pela clínica.
          </p>
        </div>
        <button
          type="button"
          onClick={abrirCadastro}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-sm hover:opacity-90"
        >
          <UserPlus className="w-4 h-4" aria-hidden />
          Cadastrar ou vincular médico
        </button>
      </div>

      {carregando ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Carregando médicos…
        </div>
      ) : medicos.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-2">
          <Stethoscope className="w-8 h-8 text-muted-foreground mx-auto" aria-hidden />
          <p className="text-sm font-semibold">Nenhum médico vinculado</p>
          <p className="text-xs text-muted-foreground">
            Cadastre um novo médico ou vincule um médico já existente pelo e-mail.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {medicos.map((m) => {
            const aberto = editandoId === m.medicoId;
            return (
              <div key={m.medicoId} className="rounded-2xl border border-border bg-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold truncate">{m.nome}</p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          m.ativo
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {m.ativo ? "Ativo" : "Inativo"}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {m.crm} · {m.especialidade} · {m.email}
                    </p>
                    <p className="text-xs font-semibold mt-0.5">
                      Consulta: {formatarReais(m.valorEfetivoCentavos)} ·{" "}
                      {m.grade.padrao.length} horários na grade padrão
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => abrirEdicao(m)}
                    className="px-3 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted/60"
                  >
                    {aberto ? "Fechar editor" : "Editar preço e agenda"}
                  </button>
                </div>

                {aberto ? (
                  <div className="border-t border-border pt-4 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground">
                          Valor na clínica (R$)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editPrecoReais}
                          onChange={(e) => setEditPrecoReais(e.target.value)}
                          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
                        />
                      </div>
                      <div className="flex items-end pb-2">
                        <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editAtivo}
                            onChange={(e) => setEditAtivo(e.target.checked)}
                            className="rounded border-border"
                          />
                          Médico ativo para agendamentos nesta clínica
                        </label>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-xs font-semibold text-muted-foreground block">
                        Dias de atendimento (vazio = todos os dias)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {DIAS_SEMANA_CURTOS.map((d) => {
                          const selecionado = editDias.includes(d.id);
                          return (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => toggleDia(d.id)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                selecionado
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-background border-border hover:bg-muted"
                              }`}
                            >
                              {d.rotulo}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-muted-foreground">
                        Horários da grade (HH:MM separados por vírgula; sem 23:00–00:00)
                      </label>
                      <textarea
                        rows={2}
                        value={editHorariosTexto}
                        onChange={(e) => setEditHorariosTexto(e.target.value)}
                        placeholder="08:00, 08:30, 09:00, 14:00, 14:30"
                        className="w-full rounded-xl border border-border bg-background p-3 text-xs font-mono"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={salvandoEdit}
                      onClick={() => void salvarEdicao(m.medicoId)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" aria-hidden />
                      {salvandoEdit ? "Salvando…" : "Salvar preço e agenda"}
                    </button>

                    {/* Bloqueios de datas */}
                    <div className="border-t border-border pt-4 space-y-3">
                      <h4 className="text-xs font-bold flex items-center gap-1.5">
                        <CalendarOff className="w-3.5 h-3.5 text-muted-foreground" aria-hidden />
                        Datas bloqueadas (folgas / férias)
                      </h4>

                      <div className="flex flex-wrap items-end gap-2">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground">Data</label>
                          <input
                            type="date"
                            value={novoBloqueioDia}
                            onChange={(e) => setNovoBloqueioDia(e.target.value)}
                            className="h-9 rounded-xl border border-border bg-background px-3 text-xs"
                          />
                        </div>
                        <div className="space-y-1 flex-1 min-w-[160px]">
                          <label className="text-[11px] font-semibold text-muted-foreground">
                            Motivo (opcional)
                          </label>
                          <input
                            type="text"
                            value={novoBloqueioMotivo}
                            onChange={(e) => setNovoBloqueioMotivo(e.target.value)}
                            placeholder="Ex.: Congresso"
                            className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={salvandoBloqueio || !novoBloqueioDia}
                          onClick={() => void adicionarBloqueio(m.medicoId)}
                          className="h-9 inline-flex items-center gap-1 px-3 rounded-xl border border-border text-xs font-semibold hover:bg-muted disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden />
                          Bloquear data
                        </button>
                      </div>

                      {m.bloqueiosFuturos.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {m.bloqueiosFuturos.map((b) => (
                            <span
                              key={b.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-border bg-background text-xs"
                            >
                              <span className="font-semibold tabular-nums">{formatarDataBr(b.dia)}</span>
                              {b.motivo ? <span className="text-muted-foreground">· {b.motivo}</span> : null}
                              <button
                                type="button"
                                onClick={() => void removerBloqueio(m.medicoId, b.dia)}
                                className="text-muted-foreground hover:text-destructive"
                                aria-label={`Remover bloqueio ${b.dia}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">Nenhuma data futura bloqueada.</p>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Cadastrar / Vincular médico */}
      {modalAberto ? (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cadastrar ou vincular médico"
        >
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {credenciais ? "Acesso do médico criado" : "Adicionar médico à clínica"}
              </h3>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                className="p-1.5 rounded-lg hover:bg-muted"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {credenciais ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-primary">
                    <KeyRound className="w-4 h-4" aria-hidden />
                    Credenciais temporárias ({credenciais.nome})
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Exibidas uma única vez. O médico deverá trocar a senha no primeiro login.
                  </p>
                  <div className="rounded-xl bg-background border border-border p-3 font-mono text-xs space-y-1">
                    <p>Login: {credenciais.email}</p>
                    <p>Senha temporária: {credenciais.senhaTemporaria}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(`Login: ${credenciais.email}\nSenha temporária: ${credenciais.senhaTemporaria}`)
                        .then(() => setCopiado(true));
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                  >
                    {copiado ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiado ? "Copiado" : "Copiar credenciais"}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setModalAberto(false)}
                  className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold"
                >
                  Concluir
                </button>
              </div>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submeterNovo();
                }}
              >
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-muted">
                  <button
                    type="button"
                    onClick={() => setModo("criar")}
                    className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      modo === "criar" ? "bg-card shadow-xs" : "text-muted-foreground"
                    }`}
                  >
                    Novo médico
                  </button>
                  <button
                    type="button"
                    onClick={() => setModo("vincular")}
                    className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      modo === "vincular" ? "bg-card shadow-xs" : "text-muted-foreground"
                    }`}
                  >
                    Vincular existente
                  </button>
                </div>

                {modo === "criar" ? (
                  <>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-muted-foreground">Nome completo</label>
                      <input
                        type="text"
                        value={nome}
                        onChange={(e) => setNome(e.target.value)}
                        placeholder="Dr(a). Nome Completo"
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                        required
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground">CRM</label>
                        <input
                          type="text"
                          value={crm}
                          onChange={(e) => setCrm(e.target.value)}
                          placeholder="CRM/GO 12345"
                          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground">Especialidade</label>
                        <input
                          type="text"
                          value={especialidade}
                          onChange={(e) => setEspecialidade(e.target.value)}
                          placeholder="Clínica Médica"
                          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                          required
                        />
                      </div>
                    </div>
                  </>
                ) : null}

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">E-mail do médico</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="medico@clinica.com.br"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Valor da consulta (R$)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={precoReais}
                    onChange={(e) => setPrecoReais(e.target.value)}
                    placeholder="150"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
                    required
                  />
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
                    disabled={salvandoNovo}
                    className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
                  >
                    {salvandoNovo
                      ? "Salvando…"
                      : modo === "vincular"
                        ? "Vincular médico"
                        : "Cadastrar e ativar"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
