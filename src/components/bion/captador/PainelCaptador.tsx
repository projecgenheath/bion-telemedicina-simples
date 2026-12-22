"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useBion } from "@/lib/bion-store";
import { Logo, TelaCarregando } from "@/components/bion/brand";
import {
  ehTipoChavePixCaptador,
  ROTULOS_TIPO_PIX_CAPTADOR,
} from "@/lib/captadores-validacao";
import type { StatusPerfilCaptador } from "@/lib/captadores-modelo";

type DadosCaptadorMe = {
  usuario: {
    id: string;
    nome: string;
    email: string;
  };
  perfil: {
    id: string;
    status: StatusPerfilCaptador;
    slug: string;
    nomeExibicao: string;
    telefoneContato: string | null;
    cpfMascarado: string;
    tipoChavePix: string | null;
    chavePix: string | null;
    motivoStatus: string | null;
    aprovadoEm: string | null;
    rejeitadoEm: string | null;
    suspensoEm: string | null;
    criadoEm: string;
  };
  podeAgendar: boolean;
};

export function PainelCaptador() {
  const { sessao, sair } = useBion();
  const router = useRouter();
  const [dados, setDados] = useState<DadosCaptadorMe | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregarMe = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch("/api/captador/me", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as DadosCaptadorMe & { erro?: string };
      if (!res.ok) {
        setErro(data.erro ?? "Não foi possível carregar seu perfil de captador.");
        return;
      }
      setDados(data);
    } catch {
      setErro("Falha de conexão ao carregar seu painel.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (sessao.role !== "captador") return;
    void carregarMe();
  }, [sessao.role, carregarMe]);

  if (sessao.role !== "captador") {
    return <TelaCarregando texto="Redirecionando…" />;
  }

  if (carregando && !dados) {
    return <TelaCarregando texto="Carregando painel do captador…" />;
  }

  const aoSair = async () => {
    await sair();
    router.replace("/entrar");
  };

  const perfil = dados?.perfil;
  const tipoPixRotulo =
    perfil?.tipoChavePix && ehTipoChavePixCaptador(perfil.tipoChavePix)
      ? ROTULOS_TIPO_PIX_CAPTADOR[perfil.tipoChavePix]
      : perfil?.tipoChavePix;

  return (
    <div className="min-h-svh bg-background flex flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-card/85 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Logo />
            <span className="hidden sm:inline-flex items-center rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              Captador BION
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void carregarMe()}
              disabled={carregando}
              aria-label="Atualizar status"
              className="inline-flex items-center justify-center rounded-xl border border-border bg-background p-2 text-muted-foreground hover:text-foreground transition disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${carregando ? "animate-spin" : ""}`} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => void aoSair()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs sm:text-sm font-medium text-foreground hover:bg-muted/60 transition"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 space-y-6">
        {erro && !perfil ? (
          <div
            role="alert"
            className="rounded-3xl border border-destructive/40 bg-card p-6 sm:p-8 text-center space-y-4"
          >
            <AlertTriangle className="h-8 w-8 text-destructive mx-auto" aria-hidden />
            <div className="space-y-1">
              <h1 className="text-lg font-bold">Não foi possível carregar</h1>
              <p className="text-sm text-muted-foreground">{erro}</p>
            </div>
            <button
              type="button"
              onClick={() => void carregarMe()}
              className="rounded-2xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
            >
              Tentar novamente
            </button>
          </div>
        ) : null}

        {perfil?.status === "pendente" ? (
          <section className="rounded-3xl border border-amber-500/30 bg-card p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600">
                <Clock className="h-6 w-6" aria-hidden />
              </div>
              <div className="space-y-1.5">
                <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                  Pendente de aprovação
                </span>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                  Cadastro em análise
                </h1>
                <p className="text-sm text-muted-foreground">
                  Recebemos seus dados, <strong>{perfil.nomeExibicao}</strong>. Assim que o
                  administrador da BION aprovar seu cadastro, seu painel e sua página exclusiva de
                  agendamento de pacientes serão liberados automaticamente.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-border bg-muted/30 p-4 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Identificador reservado</p>
                <p className="font-semibold">@{perfil.slug}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Telefone</p>
                <p className="font-medium">{perfil.telefoneContato ?? "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">CPF protegido</p>
                <p className="font-medium">{perfil.cpfMascarado}</p>
              </div>
            </div>
          </section>
        ) : null}

        {perfil?.status === "rejeitado" ? (
          <section className="rounded-3xl border border-destructive/30 bg-card p-6 sm:p-8 shadow-sm space-y-5">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                <Ban className="h-6 w-6" aria-hidden />
              </div>
              <div className="space-y-1.5">
                <span className="inline-flex items-center rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-destructive">
                  Não aprovado
                </span>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                  Cadastro não aprovado
                </h1>
                <p className="text-sm text-muted-foreground">
                  No momento, o seu cadastro como captador BION não foi aprovado pela administração.
                  O agendamento de pacientes permanece bloqueado para esta conta.
                </p>
              </div>
            </div>

            {perfil.motivoStatus ? (
              <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-4 text-sm space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-destructive">
                  Motivo informado
                </p>
                <p className="text-foreground">{perfil.motivoStatus}</p>
              </div>
            ) : null}
          </section>
        ) : null}

        {perfil?.status === "suspenso" ? (
          <section className="rounded-3xl border border-destructive/30 bg-card p-6 sm:p-8 shadow-sm space-y-5">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                <AlertTriangle className="h-6 w-6" aria-hidden />
              </div>
              <div className="space-y-1.5">
                <span className="inline-flex items-center rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-destructive">
                  Suspenso
                </span>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                  Acesso temporariamente suspenso
                </h1>
                <p className="text-sm text-muted-foreground">
                  Seu acesso ao painel de captador foi temporariamente suspenso pela equipe BION.
                  Enquanto estiver suspenso, não é possível realizar novos agendamentos.
                </p>
              </div>
            </div>

            {perfil.motivoStatus ? (
              <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-4 text-sm space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-destructive">
                  Motivo informado
                </p>
                <p className="text-foreground">{perfil.motivoStatus}</p>
              </div>
            ) : null}
          </section>
        ) : null}

        {perfil?.status === "aprovado" ? (
          <div className="space-y-6">
            <section className="rounded-3xl border border-emerald-500/30 bg-card p-6 sm:p-8 shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                    <CheckCircle2 className="h-6 w-6" aria-hidden />
                  </div>
                  <div className="space-y-1">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                      Captador aprovado
                    </span>
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                      Olá, {perfil.nomeExibicao}
                    </h1>
                    <p className="text-sm text-muted-foreground">
                      Sua conta de captador está ativa e vinculada à sua área exclusiva.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-border bg-muted/30 p-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Identificador exclusivo</p>
                  <p className="font-semibold">@{perfil.slug}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">bionsaude.app/captador</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Contato</p>
                  <p className="font-medium">{perfil.telefoneContato ?? "—"}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{dados?.usuario.email}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">PIX para repasse</p>
                  <p className="font-medium">
                    {perfil.chavePix ? `${tipoPixRotulo}: ${perfil.chavePix}` : "Não informado"}
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-sm flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Sparkles className="h-5 w-5" aria-hidden />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold">
                  Agendamento de pacientes e comissões em breve
                </h2>
                <p className="text-sm text-muted-foreground">
                  Seu cadastro já está aprovado e pronto. O módulo exclusivo de agendamento de
                  pacientes, carteira de 12 meses e acompanhamento de comissões entra na próxima
                  atualização da plataforma.
                </p>
              </div>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
