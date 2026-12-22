"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Send, WifiOff, X } from "lucide-react";
import { AlertaMidia } from "@/components/bion/consulta/AlertaMidia";
import { BarraChamada } from "@/components/bion/chamada/BarraChamada";
import { VideoChamada916 } from "@/components/bion/chamada/VideoChamada916";
import { useAtalhosChamada } from "@/components/bion/chamada/useAtalhosChamada";
import { useCamerasDisponiveis } from "@/components/bion/chamada/useCamerasDisponiveis";
import { conectadoSemMidiaRemota, textoForaDaJanela, textoSemMidiaRemota } from "@/lib/teleconsulta-logica";
import type { MsgChat } from "@/lib/teleconsulta-chamada";
import { useTeleconsulta } from "@/lib/use-teleconsulta";
import { BOTAO } from "./comum";
import "@/components/bion/chamada/chamada-paciente.css";

/**
 * Sala de vídeo do paciente do link. Mesmo motor WebRTC e mesma casca da sala
 * do app, sem o store do app (que exige login): fala só com /api/c/<token>.
 */
export function SalaPacienteLink({
  base,
  consultaId,
  medico,
  especialidade,
  onSair,
}: {
  base: string;
  consultaId: string;
  medico: string;
  especialidade: string;
  onSair: () => void;
}) {
  const tele = useTeleconsulta(consultaId, base);
  const { streamLocalRef, streamRemotoRef, localPronto, remotoPronto } = tele;
  const localRef = useRef<HTMLVideoElement>(null);
  const remotoRef = useRef<HTMLVideoElement>(null);
  const [mensagens, setMensagens] = useState(false);
  const [lidas, setLidas] = useState(0);
  const [virando, setVirando] = useState(false);
  const cameras = useCamerasDisponiveis(localPronto);
  const atalhos = useAtalhosChamada({
    onMic: tele.toggleMic,
    onCam: tele.toggleCam,
    podeOcultar: remotoPronto && !mensagens,
    ativo: !mensagens,
  });

  useEffect(() => {
    if (localRef.current) localRef.current.srcObject = streamLocalRef.current;
  }, [localPronto, streamLocalRef, tele.cameraTraseira]);
  useEffect(() => {
    if (remotoRef.current) remotoRef.current.srcObject = streamRemotoRef.current;
  }, [remotoPronto, streamRemotoRef]);

  const { sair: sairDaChamada } = tele;
  const sair = useCallback(() => {
    sairDaChamada();
    onSair();
  }, [sairDaChamada, onSair]);

  if (tele.erroSala || tele.naoEncontrada) {
    return (
      <Recado titulo="Não foi possível abrir a sala" onVoltar={onSair}>
        {tele.erroSala === "sessao"
          ? "Sua sessão terminou. Volte e confirme seus dados novamente."
          : tele.erroSala === "pagamento"
            ? "O pagamento desta consulta ainda não foi confirmado."
            : "Volte e tente novamente."}
      </Recado>
    );
  }
  // Com o vídeo do médico na tela, a chamada não é cortada quando a janela da sala vence.
  if (tele.foraDaJanela && !remotoPronto) {
    const t = textoForaDaJanela(tele.foraDaJanela, Date.now());
    return (
      <Recado titulo={t.titulo} onVoltar={onSair}>
        {t.detalhe}
      </Recado>
    );
  }

  const conectado = tele.status === "conectado";
  const doMedico = tele.chat.filter((m) => !m.minha).length;
  const naoLidas = mensagens ? 0 : Math.max(0, doMedico - lidas);
  const iniciais = medico
    .replace(/^(dra?\.?)\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0] ?? "")
    .join("")
    .toUpperCase();

  return (
    <VideoChamada916
      videoRemotoRef={remotoRef}
      videoLocalRef={localRef}
      remotoPronto={remotoPronto}
      camAtivo={tele.camAtivo}
      espelharLocal={!tele.cameraTraseira}
      semCameraLocal={tele.semVideo}
      contraparteNome={medico}
      contraparteDetalhe={`${especialidade} · Teleconsulta`}
      iniciais={iniciais}
      conectado={conectado}
      qualidade={tele.qualidade}
      reconectando={tele.reconectando}
      semMidiaRemota={conectadoSemMidiaRemota(tele)}
      selo={conectado ? { texto: "Em consulta", online: true } : { texto: tele.outroOnline ? "Médico na sala" : "Sala aberta", online: tele.outroOnline }}
      espera={
        tele.status === "encerrada"
          ? { titulo: "Consulta encerrada", detalhe: "A chamada terminou. Toque em Sair para voltar." }
          : tele.outroSaiu
          ? { titulo: "O médico saiu da chamada", detalhe: "Aguarde nesta tela: ele pode voltar." }
          : conectadoSemMidiaRemota(tele)
            ? { ...textoSemMidiaRemota("paciente"), online: true }
          : tele.outroOnline
            ? { titulo: "Conectando com o médico…", animar: true, online: true }
            : { titulo: "O médico vai entrar em instantes", detalhe: "Mantenha esta tela aberta.", animar: true }
      }
      painelAberto={mensagens}
      overlaysVisiveis={atalhos.visivel}
      handlers={atalhos.handlers}
      avisos={
        tele.erroMidia || tele.conexaoInstavel ? (
          <>
            {tele.conexaoInstavel ? (
              <p role="status" className="bpc-chip bpc-chip-alerta">
                <WifiOff aria-hidden /> Conexão instável. Tentando de novo…
              </p>
            ) : null}
            {tele.erroMidia ? (
              <div className="bpc-alerta">
                <AlertaMidia mensagem={tele.erroMidia} />
              </div>
            ) : null}
          </>
        ) : null
      }
      barra={
        <BarraChamada
          micAtivo={tele.micAtivo}
          camAtivo={tele.camAtivo}
          semCamera={tele.semVideo}
          semMic={tele.semAudio}
          onMic={tele.toggleMic}
          onCam={tele.toggleCam}
          podeVirar={cameras > 1 && localPronto && !tele.semVideo}
          virando={virando}
          onVirar={() => {
            setVirando(true);
            void tele.trocarCamera().finally(() => setVirando(false));
          }}
          onMensagens={() => setMensagens(true)}
          naoLidas={naoLidas}
          mensagensAbertas={mensagens}
          onEncerrar={sair}
          rotuloEncerrar="Sair"
          ariaEncerrar="Sair da chamada"
          visivel={atalhos.visivel}
        />
      }
    >
      <Dialog.Root
        open={mensagens}
        onOpenChange={(aberta) => {
          setMensagens(aberta);
          if (!aberta) setLidas(doMedico);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="bpc-overlay" />
          <Dialog.Content className="bpc-folha" aria-describedby={undefined}>
            <span aria-hidden className="bpc-folha-alca" />
            <div className="bpc-folha-topo">
              <Dialog.Title className="bpc-folha-titulo">Mensagens da consulta</Dialog.Title>
              <Dialog.Close aria-label="Fechar mensagens" className="bpc-folha-fechar">
                <X aria-hidden />
              </Dialog.Close>
            </div>
            <Mensagens chat={tele.chat} onEnviar={tele.enviarChat} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </VideoChamada916>
  );
}

function Mensagens({ chat, onEnviar }: { chat: MsgChat[]; onEnviar: (t: string) => void }) {
  const [texto, setTexto] = useState("");
  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!texto.trim()) return;
    onEnviar(texto.trim());
    setTexto("");
  }
  return (
    <>
      <div className="flex min-h-40 flex-1 flex-col gap-2 overflow-y-auto px-4" aria-live="polite">
        {chat.length === 0 ? <p className="py-8 text-center text-sm opacity-70">Nenhuma mensagem ainda.</p> : null}
        {chat.map((m) => (
          <p
            key={m.id}
            className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${m.minha ? "self-end bg-primary text-primary-foreground" : "self-start bg-black/5 dark:bg-white/10"}`}
          >
            {m.texto}
          </p>
        ))}
      </div>
      <form onSubmit={enviar} className="flex gap-2 p-4">
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={1000}
          aria-label="Mensagem"
          placeholder="Escreva uma mensagem"
          className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-transparent px-3 text-base"
        />
        <button type="submit" aria-label="Enviar" className="grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground">
          <Send className="size-5" aria-hidden />
        </button>
      </form>
    </>
  );
}

function Recado({ titulo, children, onVoltar }: { titulo: string; children: ReactNode; onVoltar: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6">
      <div className="w-full max-w-sm space-y-4 text-center">
        <h1 className="text-xl font-semibold text-foreground">{titulo}</h1>
        <p className="text-sm text-muted-foreground">{children}</p>
        <button type="button" className={BOTAO} onClick={onVoltar}>
          Voltar
        </button>
      </div>
    </main>
  );
}
