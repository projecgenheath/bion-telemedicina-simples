"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Loader2, LogOut, TriangleAlert, UserX, WifiOff } from "lucide-react";
import { BotaoRodape, CartaoAgenda, FolhaConsulta, LinhaAgenda, RodapeFolha } from "@/components/bion/consulta/agenda-ui";
import { efeitoFaltaPaciente, type ModeloPagamentoWire } from "@/lib/recebimento-modelo";

/** Estado vindo de GET /api/medico/consultas/[id]/desfecho. */
export type EstadoDesfecho = {
  consultaId: string;
  status: string;
  dataInicio: string;
  prazo: string;
  agora: string;
  pacienteEsteve: boolean;
  medicoEntrouEm: string | null;
  falta: { pode: boolean; liberaEm: string | null; mensagem: string | null };
  desfecho: { tipo: string; motivo: string; por: string } | null;
  /** Emenda 27/11: qual modelo de pagamento está ativo; ausente no servidor antigo. */
  modelo?: ModeloPagamentoWire;
};

export type EscolhaEncerrar = "concluir" | "falta_paciente" | "falha_tecnica" | "sair";

const ROTULO_DESFECHO: Record<string, string> = {
  falta_paciente: "Falta do paciente",
  falha_tecnica: "Falha técnica",
};

const fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

function mmss(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Escolha ao encerrar a sala (só o MÉDICO). Regras do Alisson (06/10/2026):
 *  - paciente nunca entrou depois do horário: "Paciente não compareceu"
 *    (desativado com contagem até o horário + 15 min), "Falha técnica" ou
 *    "Sair sem concluir" — NUNCA concluir (o servidor também recusa);
 *  - paciente presente (ou entrou e a conexão caiu): "Concluir" ou "Falha técnica".
 * O servidor confere tudo de novo; uma recusa (409) aparece aqui.
 */
export function EncerrarAtendimento({
  aberto,
  consultaId,
  outroOnline,
  onFechar,
  onEscolher,
}: {
  aberto: boolean;
  consultaId: string | undefined;
  /** Presença do paciente vista pelo cliente agora (complementa o servidor). */
  outroOnline: boolean;
  onFechar: () => void;
  /** Executa a escolha; devolve uma mensagem de erro (recusa do servidor) ou null. */
  onEscolher: (escolha: EscolhaEncerrar) => Promise<string | null>;
}) {
  const [estado, setEstado] = useState<EstadoDesfecho | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<EscolhaEncerrar | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  /** Diferença relógio do servidor − relógio do aparelho (contagem certa mesmo com o relógio do celular adiantado). */
  const [desvio, setDesvio] = useState(0);

  const carregar = useCallback(async () => {
    if (!consultaId) return;
    setCarregando(true);
    try {
      const res = await fetch(`/api/medico/consultas/${encodeURIComponent(consultaId)}/desfecho`, {
        headers: { "Content-Type": "application/json" },
      });
      const json = (await res.json().catch(() => null)) as (EstadoDesfecho & { erro?: string }) | null;
      if (!res.ok || !json) {
        setErro(json?.erro ?? "Não foi possível conferir a sala agora.");
      } else {
        setDesvio(Date.parse(json.agora) - Date.now());
        setEstado(json);
        setErro(null);
      }
    } catch {
      setErro("Falha de conexão com o servidor.");
    } finally {
      setCarregando(false);
    }
  }, [consultaId]);

  useEffect(() => {
    if (!aberto) return;
    setEnviando(null);
    void carregar();
  }, [aberto, carregar]);

  useEffect(() => {
    if (!aberto) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [aberto]);

  const liberaEm = estado?.falta.liberaEm ? Date.parse(estado.falta.liberaEm) : null;
  const faltaMs = liberaEm === null ? 0 : liberaEm - (agora + desvio);
  // A contagem chegou a zero: confirma com o servidor (que decide).
  const pediuNoZero = useRef(false);
  useEffect(() => {
    if (!aberto || !estado || estado.falta.pode || liberaEm === null) return;
    if (faltaMs > 0) {
      pediuNoZero.current = false;
      return;
    }
    if (pediuNoZero.current) return;
    pediuNoZero.current = true;
    void carregar();
  }, [aberto, estado, liberaEm, faltaMs, carregar]);

  const escolher = async (e: EscolhaEncerrar) => {
    if (enviando) return;
    setEnviando(e);
    setErro(null);
    const msg = await onEscolher(e);
    if (msg) {
      setErro(msg);
      setEnviando(null);
      void carregar();
    }
  };

  const comPaciente = !!estado?.pacienteEsteve || outroOnline;
  const desfecho = estado?.desfecho ?? null;
  const encerrada = estado && !["confirmada", "em_espera", "pendente_anamnese"].includes(estado.status);
  const ocupado = enviando !== null;

  const fmtLibera = liberaEm !== null ? fmtHora.format(liberaEm) : null;

  return (
    <FolhaConsulta
      aberto={aberto}
      onFechar={() => (ocupado ? undefined : onFechar())}
      titulo="Encerrar atendimento"
      subtitulo={
        estado && !desfecho && !encerrada
          ? comPaciente
            ? "O paciente entrou na sala. Como terminou o atendimento?"
            : "O paciente não entrou na sala depois do horário. A consulta não pode ser concluída sem ele."
          : "Escolha como fica esta consulta."
      }
      foraFecha={false}
    >
      <div className="space-y-3" data-bm-encerrar>
        {carregando && !estado ? (
          <p className="bm-cfg-cartao bm-cfg-texto-2 inline-flex w-full items-center gap-2" role="status">
            <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden /> Conferindo a sala…
          </p>
        ) : null}

        {estado && (desfecho || encerrada) ? (
          <>
            <CartaoAgenda
              id="encerrar-ja"
              icone={CheckCircle2}
              titulo="Nada a registrar"
              subtitulo={
                desfecho
                  ? `Esta consulta já tem desfecho registrado: ${ROTULO_DESFECHO[desfecho.tipo] ?? desfecho.tipo}${desfecho.por === "sistema" ? " (pelo sistema)" : ""}.`
                  : estado.status === "concluida"
                    ? "Esta consulta já foi concluída."
                    : "Esta consulta não está mais ativa."
              }
            />
            <RodapeFolha>
              <BotaoRodape disabled={ocupado} onClick={() => void escolher("sair")}>
                Sair da sala
              </BotaoRodape>
            </RodapeFolha>
          </>
        ) : null}

        {estado && !desfecho && !encerrada ? (
          <>
            <CartaoAgenda id="encerrar-opcoes" icone={LogOut} titulo="Desfecho" subtitulo="O servidor confere de novo antes de registrar.">
              <div className="grid gap-1.5">
                {comPaciente ? (
                  <LinhaAgenda
                    icone={CheckCircle2}
                    tom="ok"
                    disabled={ocupado}
                    onClick={() => void escolher("concluir")}
                    titulo={enviando === "concluir" ? "Concluindo…" : "Concluir consulta"}
                    sub="O atendimento aconteceu (mesmo que a conexão tenha caído no fim). Você recebe normalmente."
                  />
                ) : (
                  <LinhaAgenda
                    icone={UserX}
                    disabled={ocupado || !estado.falta.pode}
                    onClick={() => void escolher("falta_paciente")}
                    aria-describedby="bm-falta-ajuda"
                    titulo={enviando === "falta_paciente" ? "Registrando…" : "Paciente não compareceu"}
                    sub={
                      <span id="bm-falta-ajuda">
                        {estado.falta.pode
                          ? efeitoFaltaPaciente(estado.modelo, "Você recebe normalmente. O paciente pode pedir reembolso em até 7 dias.")
                          : liberaEm !== null && faltaMs > 0
                            ? `Disponível às ${fmtLibera}, 15 min depois do horário.`
                            : (estado.falta.mensagem ?? "Ainda não disponível.")}
                      </span>
                    }
                    selo={
                      !estado.falta.pode && liberaEm !== null && faltaMs > 0 ? (
                        <span className="bm-cfg-selo bm-cfg-selo-aviso inline-flex items-center gap-1 tabular-nums" role="timer" aria-live="off">
                          <Clock className="w-3 h-3" aria-hidden /> {mmss(faltaMs)}
                        </span>
                      ) : null
                    }
                  />
                )}

                <LinhaAgenda
                  icone={WifiOff}
                  tom="alerta"
                  disabled={ocupado || agora + desvio < Date.parse(estado.dataInicio)}
                  onClick={() => void escolher("falha_tecnica")}
                  titulo={enviando === "falha_tecnica" ? "Registrando…" : "Falha técnica"}
                  sub="A consulta não pôde acontecer. O paciente remarca sem custo ou recebe o valor de volta, e você não recebe por ela."
                />

                {!comPaciente ? (
                  <LinhaAgenda
                    icone={LogOut}
                    disabled={ocupado}
                    onClick={() => void escolher("sair")}
                    titulo="Sair sem concluir"
                    sub={`Nada é registrado agora. Dá para marcar pela agenda até ${fmtHora.format(Date.parse(estado.prazo))} de hoje.`}
                  />
                ) : null}
              </div>
            </CartaoAgenda>

            <RodapeFolha>
              <button type="button" disabled={ocupado} onClick={onFechar} className="bm-cfg-botao-sec w-full justify-center">
                Voltar à chamada
              </button>
            </RodapeFolha>
          </>
        ) : null}

        {erro ? (
          <>
            <p className="bm-cfg-erro" role="alert">
              <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
              <span>{erro}</span>
            </p>
            {/* Falha no GET de desfecho: tentar de novo aqui, sem fechar e reabrir. */}
            {!carregando && !ocupado ? (
              <BotaoRodape onClick={() => void carregar()}>Tentar novamente</BotaoRodape>
            ) : null}
          </>
        ) : null}
      </div>
    </FolhaConsulta>
  );
}
