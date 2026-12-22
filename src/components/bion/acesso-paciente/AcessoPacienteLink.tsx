"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Loader2, LogOut, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/bion/brand";
import { mascararCpfDigitacao } from "@/lib/cpf";
import { PainelConsulta, type EstadoAcesso } from "./PainelConsulta";
import { SalaPacienteLink } from "./SalaPacienteLink";
import { Turnstile } from "./Turnstile";
import { BOTAO, chamarApi } from "./comum";

type Tela = "carregando" | "entrar" | "consulta" | "sala";

/** Fluxo do paciente sem conta: confirmar dados → aceite → pagar → sala → documentos. */
export function AcessoPacienteLink({
  token,
  chaveTurnstile,
  indisponivel,
}: {
  token: string;
  chaveTurnstile: string | null;
  indisponivel: boolean;
}) {
  const base = `/api/c/${encodeURIComponent(token)}`;
  const [tela, setTela] = useState<Tela>("carregando");
  const [dados, setDados] = useState<EstadoAcesso | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [retorno, setRetorno] = useState<string | null>(null);
  const jaEntrou = useRef(false);

  const carregar = useCallback(async () => {
    const r = await chamarApi<EstadoAcesso>(base);
    if (r.ok) {
      jaEntrou.current = true;
      setAviso(null);
      setDados(r.dados);
      setTela((t) => (t === "sala" ? t : "consulta"));
    } else if (r.status === 401) {
      setDados(null);
      setTela("entrar");
      if (jaEntrou.current) setAviso(r.erro);
    } else {
      setAviso(r.erro);
      setTela((t) => (t === "carregando" ? "entrar" : t));
    }
  }, [base]);

  useEffect(() => {
    const id = setTimeout(() => {
      setRetorno(new URLSearchParams(window.location.search).get("pagamento"));
      void carregar();
    }, 0);
    return () => clearTimeout(id);
  }, [carregar]);

  // Pagamento e abertura da sala mudam sem o paciente fazer nada: relê o estado.
  const aguardando = retorno === "sucesso" && !!dados && !dados.consulta.pago && dados.consulta.status !== "cancelada";
  useEffect(() => {
    if (tela !== "consulta") return;
    const id = setInterval(() => void carregar(), aguardando ? 4_000 : 30_000);
    return () => clearInterval(id);
  }, [tela, aguardando, carregar]);

  async function sair() {
    const r = await chamarApi(`${base}/sair`, { method: "POST" });
    if (!r.ok) {
      setAviso("Não foi possível sair agora. Tente novamente.");
      return;
    }
    jaEntrou.current = false;
    setDados(null);
    setAviso(null);
    setTela("entrar");
  }

  if (tela === "sala" && dados) {
    return (
      <SalaPacienteLink
        base={base}
        consultaId={dados.consulta.id}
        medico={dados.consulta.medico}
        especialidade={dados.consulta.especialidade}
        onSair={() => {
          setTela("consulta");
          void carregar();
        }}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex w-full max-w-lg items-center justify-between px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
        <Logo />
        {tela === "consulta" ? (
          <button
            type="button"
            onClick={() => void sair()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <LogOut className="size-4" aria-hidden /> Sair
          </button>
        ) : null}
      </header>
      <main className="mx-auto w-full max-w-lg space-y-4 px-4 pb-12 pt-4">
        {aviso ? <Aviso>{aviso}</Aviso> : null}
        {tela === "carregando" ? (
          <p role="status" className="flex items-center justify-center gap-2 py-20 text-muted-foreground">
            <Loader2 className="size-5 animate-spin" aria-hidden /> Carregando…
          </p>
        ) : null}
        {tela === "entrar" ? (
          <FormularioAcesso
            base={base}
            chaveTurnstile={chaveTurnstile}
            indisponivel={indisponivel}
            onEntrou={() => {
              setAviso(null);
              void carregar();
            }}
          />
        ) : null}
        {tela === "consulta" && dados ? (
          <PainelConsulta
            base={base}
            dados={dados}
            retorno={retorno}
            onMudou={carregar}
            onEntrarSala={() => setTela("sala")}
          />
        ) : null}
      </main>
    </div>
  );
}

function Aviso({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-foreground">
      {children}
    </p>
  );
}

function FormularioAcesso({
  base,
  chaveTurnstile,
  indisponivel,
  onEntrou,
}: {
  base: string;
  chaveTurnstile: string | null;
  indisponivel: boolean;
  onEntrou: () => void;
}) {
  const [cpf, setCpf] = useState("");
  const [nascimento, setNascimento] = useState("");
  const [robo, setRobo] = useState("");
  const [rodada, setRodada] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const pronto = cpf.replace(/\D/g, "").length === 11 && !!nascimento && (!chaveTurnstile || !!robo);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!pronto || enviando) return;
    setEnviando(true);
    setErro(null);
    const r = await chamarApi(`${base}/validar`, {
      method: "POST",
      corpo: { cpf, dataNascimento: nascimento, turnstileToken: robo },
    });
    setEnviando(false);
    if (r.ok) return onEntrou();
    setErro(r.erro);
    setRobo(""); // o token do Turnstile só vale uma vez
    setRodada((n) => n + 1);
  }

  if (indisponivel) {
    return <Aviso>Acesso temporariamente indisponível. Tente novamente mais tarde.</Aviso>;
  }
  const campo =
    "mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-4 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary";
  return (
    <form onSubmit={enviar} className="space-y-5 rounded-3xl border border-border bg-card p-6" autoComplete="off">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Acesse sua consulta</h1>
        <p className="mt-1 text-sm text-muted-foreground">Confirme os dados informados no agendamento.</p>
      </div>
      <label className="block text-sm font-medium text-foreground">
        CPF
        <input
          className={campo}
          inputMode="numeric"
          autoComplete="off"
          placeholder="000.000.000-00"
          value={cpf}
          onChange={(e) => setCpf(mascararCpfDigitacao(e.target.value))}
          required
        />
      </label>
      <label className="block text-sm font-medium text-foreground">
        Data de nascimento
        <input
          className={campo}
          type="date"
          autoComplete="off"
          min="1900-01-01"
          value={nascimento}
          onChange={(e) => setNascimento(e.target.value)}
          required
        />
      </label>
      {chaveTurnstile ? (
        <Turnstile
          key={rodada}
          chave={chaveTurnstile}
          onToken={setRobo}
          onErro={() => setErro("A verificação de segurança não carregou. Confira sua internet e recarregue a página.")}
        />
      ) : null}
      {erro ? <Aviso>{erro}</Aviso> : null}
      <button type="submit" disabled={!pronto || enviando} className={BOTAO}>
        {enviando ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null} Continuar
      </button>
      <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="size-4" aria-hidden /> Seus dados são usados só para confirmar que é você.
      </p>
    </form>
  );
}
