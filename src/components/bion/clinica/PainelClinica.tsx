"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  KeyRound,
  LogOut,
  ShieldCheck,
  Stethoscope,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useBion } from "@/lib/bion-store";
import { Logo, TelaCarregando } from "@/components/bion/brand";
import { formatarCnpj } from "@/lib/cnpj";
import { validarSenhaForte } from "@/lib/senha-forte";
import { AbaConsultas } from "./AbaConsultas";
import { AbaMedicos } from "./AbaMedicos";
import type { DadosClinicaMe, MedicoClinicaItem } from "./tipos";

type Aba = "consultas" | "medicos" | "conta";

export function PainelClinica() {
  const { sessao, sair, trocarSenha } = useBion();
  const router = useRouter();
  const [aba, setAba] = useState<Aba>("consultas");
  const [dados, setDados] = useState<DadosClinicaMe | null>(null);
  const [medicos, setMedicos] = useState<MedicoClinicaItem[]>([]);
  const [carregandoMe, setCarregandoMe] = useState(true);
  const [carregandoMedicos, setCarregandoMedicos] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  // Troca de senha na aba Clínica / Conta
  const [senhaAtual, setSenhaAtual] = useState("");
  const [novaSenha, setNovaSenha] = useState("");
  const [confirmaSenha, setConfirmaSenha] = useState("");
  const [salvandoSenha, setSalvandoSenha] = useState(false);

  const carregarMe = useCallback(async () => {
    setCarregandoMe(true);
    setErro(null);
    try {
      const res = await fetch("/api/clinica/me", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as DadosClinicaMe & { erro?: string };
      if (!res.ok) {
        setErro(data.erro ?? "Não foi possível carregar os dados da clínica.");
        return;
      }
      setDados(data);
    } catch {
      setErro("Falha de conexão ao carregar os dados da clínica.");
    } finally {
      setCarregandoMe(false);
    }
  }, []);

  const carregarMedicos = useCallback(async () => {
    setCarregandoMedicos(true);
    try {
      const res = await fetch("/api/clinica/medicos", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { medicos?: MedicoClinicaItem[] };
      if (res.ok) setMedicos(data.medicos ?? []);
    } finally {
      setCarregandoMedicos(false);
    }
  }, []);

  useEffect(() => {
    if (sessao.role !== "clinica") return;
    void carregarMe();
    void carregarMedicos();
  }, [sessao.role, carregarMe, carregarMedicos]);

  if (sessao.role !== "clinica") {
    return <TelaCarregando texto="Redirecionando…" />;
  }

  if (carregandoMe && !dados) {
    return <TelaCarregando texto="Carregando painel da clínica…" />;
  }

  const aoSair = async () => {
    await sair();
    router.replace("/entrar");
  };

  const aoSalvarSenha = async () => {
    if (salvandoSenha) return;
    if (!senhaAtual) {
      toast.error("Informe a senha atual.");
      return;
    }
    const erroNova = validarSenhaForte(novaSenha);
    if (erroNova) {
      toast.error(erroNova);
      return;
    }
    if (novaSenha !== confirmaSenha) {
      toast.error("A confirmação não corresponde à nova senha.");
      return;
    }
    setSalvandoSenha(true);
    const r = await trocarSenha(senhaAtual, novaSenha);
    setSalvandoSenha(false);
    if (r.ok) {
      toast.success("Senha atualizada com sucesso.");
      setSenhaAtual("");
      setNovaSenha("");
      setConfirmaSenha("");
    } else if (r.erro) {
      toast.error(r.erro);
    }
  };

  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Logo size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{dados?.clinica.nome ?? "Painel da Clínica"}</p>
              <p className="text-xs text-muted-foreground truncate">
                {sessao.nome} · {dados?.usuario.papel === "recepcao" ? "Recepção" : "Gestor"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void aoSair()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden />
            <span>Sair</span>
          </button>
        </div>

        {/* Navegação em abas */}
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          <nav className="flex gap-1 overflow-x-auto pb-2" aria-label="Seções do painel da clínica">
            {[
              { id: "consultas" as const, rotulo: "Consultas / Agenda", icone: Calendar },
              { id: "medicos" as const, rotulo: "Médicos e Preços", icone: Stethoscope },
              { id: "conta" as const, rotulo: "Clínica / Conta", icone: Building2 },
            ].map((item) => {
              const Icone = item.icone;
              const ativa = aba === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAba(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    ativa
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  }`}
                >
                  <Icone className="w-3.5 h-3.5" aria-hidden />
                  {item.rotulo}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {erro ? (
          <div
            className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5 flex items-center justify-between gap-4"
            role="alert"
          >
            <p className="text-sm font-medium">{erro}</p>
            <button
              type="button"
              onClick={() => void carregarMe()}
              className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold shrink-0"
            >
              Tentar novamente
            </button>
          </div>
        ) : null}

        {aba === "consultas" ? (
          <AbaConsultas
            medicos={medicos}
            onMutacao={() => {
              void carregarMe();
            }}
          />
        ) : null}

        {aba === "medicos" ? (
          <AbaMedicos
            medicos={medicos}
            carregando={carregandoMedicos}
            onRecarregar={() => {
              void carregarMedicos();
              void carregarMe();
            }}
          />
        ) : null}

        {aba === "conta" && dados ? (
          <div className="space-y-6">
            <section className="rounded-3xl border border-border bg-card p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Building2 className="w-6 h-6" aria-hidden />
                  </div>
                  <div>
                    <h1 className="text-xl font-bold">{dados.clinica.nome}</h1>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      CNPJ {formatarCnpj(dados.clinica.cnpj)}
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                    dados.clinica.status === "ativa"
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "bg-destructive/10 text-destructive"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden />
                  {dados.clinica.status === "ativa" ? "Clínica ativa" : "Clínica suspensa"}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="rounded-2xl border border-border bg-background/60 p-4 space-y-1">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium">
                    <CreditCard className="w-4 h-4" aria-hidden />
                    Modo de cobrança
                  </div>
                  <p className="text-sm font-semibold">
                    {dados.clinica.modoCobranca === "stripe"
                      ? "Stripe Connect (no app)"
                      : "Fora do app (recepção confirma)"}
                  </p>
                </div>

                <div className="rounded-2xl border border-border bg-background/60 p-4 space-y-1">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium">
                    <Stethoscope className="w-4 h-4" aria-hidden />
                    Médicos vinculados
                  </div>
                  <p className="text-2xl font-bold tabular-nums">{dados.clinica.contagem.medicos}</p>
                </div>

                <div className="rounded-2xl border border-border bg-background/60 p-4 space-y-1">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium">
                    <Users className="w-4 h-4" aria-hidden />
                    Usuários da clínica
                  </div>
                  <p className="text-2xl font-bold tabular-nums">{dados.clinica.contagem.usuarios}</p>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-border bg-card p-6 shadow-sm max-w-md space-y-4">
              <h2 className="text-base font-bold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-primary" aria-hidden />
                Alterar senha da conta
              </h2>

              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void aoSalvarSenha();
                }}
              >
                <div className="space-y-1">
                  <label htmlFor="clinica-senha-atual" className="text-xs font-semibold text-muted-foreground">
                    Senha atual
                  </label>
                  <input
                    id="clinica-senha-atual"
                    type="password"
                    autoComplete="current-password"
                    value={senhaAtual}
                    onChange={(e) => setSenhaAtual(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="clinica-senha-nova" className="text-xs font-semibold text-muted-foreground">
                    Nova senha
                  </label>
                  <input
                    id="clinica-senha-nova"
                    type="password"
                    autoComplete="new-password"
                    value={novaSenha}
                    onChange={(e) => setNovaSenha(e.target.value)}
                    placeholder="Mínimo 10 caracteres, com letras e números"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="clinica-senha-confirma" className="text-xs font-semibold text-muted-foreground">
                    Confirmar nova senha
                  </label>
                  <input
                    id="clinica-senha-confirma"
                    type="password"
                    autoComplete="new-password"
                    value={confirmaSenha}
                    onChange={(e) => setConfirmaSenha(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={salvandoSenha}
                  className="h-10 w-full rounded-xl bg-primary text-primary-foreground text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden />
                  {salvandoSenha ? "Salvando…" : "Atualizar senha"}
                </button>
              </form>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
