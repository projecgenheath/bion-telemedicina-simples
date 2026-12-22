"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, Loader2, LogOut } from "lucide-react";
import { Logo } from "@/components/bion/brand";
import { JANELA_DOCUMENTOS_RECENTES_DIAS } from "@/lib/acesso-paciente-link";
import { API_PORTAL } from "@/lib/acesso-paciente-portal";
import { ListaDocumentos, PainelConsulta, type DocResumo, type EstadoAcesso } from "./PainelConsulta";
import { SalaPacienteLink } from "./SalaPacienteLink";
import { chamarApi } from "./comum";

export type ConsultaPortal = Pick<EstadoAcesso, "consulta" | "sala" | "aceitePendente"> & {
  podePagar: boolean;
  podeEntrar: boolean;
};
export type EstadoPortal = {
  agoraServidor: string;
  paciente: { nome: string; cpf: string };
  consultas: ConsultaPortal[];
  documentos: DocResumo[];
};

const fmt = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Página inteira de propósito: a tela de login tem outra política de segurança e não pode herdar esta. */
const irParaEntrar = () => window.location.replace("/entrar");

export function situacao(c: ConsultaPortal): string {
  const s = c.consulta.status;
  if (s === "cancelada") return "Cancelada";
  if (s === "concluida") return "Concluída";
  if (s === "falta_paciente") return "Não realizada";
  if (s === "aguardando_reagendamento") return "Aguardando nova data";
  if (c.podeEntrar) return "Sala aberta";
  if (c.podePagar) return "Aguardando pagamento";
  return c.consulta.pago ? "Confirmada" : "Pagamento não realizado";
}

export function separar(consultas: ConsultaPortal[]) {
  const ativa = (c: ConsultaPortal) => ["confirmada", "em_espera"].includes(c.consulta.status) && c.sala.estado !== "fechada";
  return {
    proximas: consultas.filter(ativa).sort((a, b) => a.consulta.dataInicio.localeCompare(b.consulta.dataInicio)),
    anteriores: consultas.filter((c) => !ativa(c)),
  };
}

/** Portal do paciente que entrou com CPF + data de nascimento. */
export function PortalPaciente() {
  const [dados, setDados] = useState<EstadoPortal | null>(null);
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [naSala, setNaSala] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [retorno, setRetorno] = useState<{ pagamento: string | null; consultaId: string | null } | null>(null);

  const carregar = useCallback(async () => {
    const r = await chamarApi<EstadoPortal>(`${API_PORTAL}/me`);
    if (r.ok) {
      setDados(r.dados);
      setAviso(null);
    } else if (r.status === 401) irParaEntrar();
    else setAviso(r.erro);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      const q = new URLSearchParams(window.location.search);
      if (q.get("pagamento")) {
        setRetorno({ pagamento: q.get("pagamento"), consultaId: q.get("consulta") });
        setAbertaId(q.get("consulta"));
      }
      void carregar();
    }, 0);
    return () => clearTimeout(id);
  }, [carregar]);

  const aberta = dados?.consultas.find((c) => c.consulta.id === abertaId) ?? null;
  const pagamento = aberta && retorno?.consultaId === aberta.consulta.id ? retorno.pagamento : null;
  const aguardando = pagamento === "sucesso" && !!aberta && !aberta.consulta.pago && aberta.consulta.status !== "cancelada";
  // Pagamento, sala e documentos mudam sem a pessoa fazer nada: relê o estado.
  useEffect(() => {
    if (naSala) return;
    const id = setInterval(() => void carregar(), aguardando ? 4_000 : 30_000);
    return () => clearInterval(id);
  }, [naSala, aguardando, carregar]);

  async function sair() {
    const r = await chamarApi(`${API_PORTAL}/sair`, { method: "POST" });
    if (r.ok) irParaEntrar();
    else setAviso("Não foi possível sair agora. Tente novamente.");
  }

  const base = aberta ? `${API_PORTAL}/consultas/${encodeURIComponent(aberta.consulta.id)}` : "";
  if (naSala && aberta) {
    return (
      <SalaPacienteLink
        base={base}
        consultaId={aberta.consulta.id}
        medico={aberta.consulta.medico}
        especialidade={aberta.consulta.especialidade}
        onSair={() => {
          setNaSala(false);
          void carregar();
        }}
      />
    );
  }

  const botaoTopo =
    "inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted-foreground hover:text-foreground";
  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex w-full max-w-lg items-center justify-between px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
        <Logo />
        <button type="button" onClick={() => void sair()} className={botaoTopo}>
          <LogOut className="size-4" aria-hidden /> Sair
        </button>
      </header>
      <main className="mx-auto w-full max-w-lg space-y-4 px-4 pb-12 pt-4">
        {aviso ? (
          <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-foreground">
            {aviso}
          </p>
        ) : null}
        {dados && aberta ? (
          <>
            <button type="button" onClick={() => setAbertaId(null)} className={`${botaoTopo} -ml-3`}>
              <ArrowLeft className="size-4" aria-hidden /> Minhas consultas
            </button>
            <PainelConsulta
              noPortal
              base={base}
              dados={{
                agoraServidor: dados.agoraServidor,
                paciente: dados.paciente.nome,
                aceitePendente: aberta.aceitePendente,
                consulta: aberta.consulta,
                sala: aberta.sala,
              }}
              retorno={pagamento}
              onMudou={carregar}
              onEntrarSala={() => setNaSala(true)}
            />
          </>
        ) : dados ? (
          <InicioPortal dados={dados} onAbrir={setAbertaId} />
        ) : aviso ? null : (
          <p role="status" className="flex items-center justify-center gap-2 py-20 text-muted-foreground">
            <Loader2 className="size-5 animate-spin" aria-hidden /> Carregando…
          </p>
        )}
      </main>
    </div>
  );
}

export function InicioPortal({ dados, onAbrir }: { dados: EstadoPortal; onAbrir: (id: string) => void }) {
  const { proximas, anteriores } = separar(dados.consultas);
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Olá, {dados.paciente.nome.split(" ")[0]}</h1>
        {dados.paciente.cpf ? <p className="mt-1 text-sm text-muted-foreground">CPF {dados.paciente.cpf}</p> : null}
      </div>
      <Lista titulo="Próximas consultas" vazio="Você não tem consultas marcadas." itens={proximas} onAbrir={onAbrir} />
      {anteriores.length ? <Lista titulo="Consultas anteriores" vazio="" itens={anteriores} onAbrir={onAbrir} /> : null}
      <ListaDocumentos
        base={API_PORTAL}
        docs={dados.documentos}
        vazio={`Suas receitas e atestados dos últimos ${JANELA_DOCUMENTOS_RECENTES_DIAS} dias aparecem aqui.`}
      />
    </>
  );
}

function Lista({
  titulo,
  vazio,
  itens,
  onAbrir,
}: {
  titulo: string;
  vazio: string;
  itens: ConsultaPortal[];
  onAbrir: (id: string) => void;
}) {
  return (
    <section className="rounded-3xl border border-border bg-card p-6">
      <h2 className="text-lg font-semibold text-foreground">{titulo}</h2>
      {itens.length ? (
        <ul className="mt-2 divide-y divide-border">
          {itens.map((c) => (
            <li key={c.consulta.id}>
              <button
                type="button"
                onClick={() => onAbrir(c.consulta.id)}
                className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{c.consulta.medico}</span>
                  <span className="block text-xs text-muted-foreground">
                    {c.consulta.especialidade} · {fmt.format(new Date(c.consulta.dataInicio))}
                  </span>
                  <span className="mt-0.5 block text-xs font-medium text-foreground">{situacao(c)}</span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">{vazio}</p>
      )}
    </section>
  );
}
