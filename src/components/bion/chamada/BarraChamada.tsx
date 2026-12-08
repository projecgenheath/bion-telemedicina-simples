"use client";

import type { ReactNode } from "react";
import { MessageCircle, Mic, MicOff, Phone, SwitchCamera, Video, VideoOff } from "lucide-react";

/**
 * Barra de botões da chamada (hoje só a sala do paciente usa), guiada só
 * por props. Visual de vidro claro da sala do médico (botões redondos,
 * desligado em tinta escura, encerrar vermelho #E5242A), numa doca com o
 * rótulo embaixo de cada botão. Estilos em chamada-paciente.css (.bpc-*).
 *
 * Ordem: Microfone · Câmera · Virar (só com 2+ câmeras) · Mensagens · [extras] · Encerrar.
 * Botões a mais entram em `extras` (use <BotaoChamada> para o mesmo visual).
 */
export type BarraChamadaProps = {
  micAtivo: boolean;
  camAtivo: boolean;
  onMic: () => void;
  onCam: () => void;
  /** Sem track de vídeo (só áudio): o botão da câmera vira "tentar de novo" (recaptura do motor, M15) — NÃO desabilita. */
  semCamera?: boolean;
  /** Sem track de áudio: o botão do microfone vira "tentar de novo" (mesmo padrão). */
  semMic?: boolean;
  /** Mostra "Virar" (passe true só com mais de uma câmera; ver useCamerasDisponiveis). */
  podeVirar?: boolean;
  onVirar?: () => void;
  /** Troca de câmera em andamento (desabilita o botão). */
  virando?: boolean;
  /** Abre as mensagens (folha de baixo). Sem handler, o botão não aparece. */
  onMensagens?: () => void;
  /** Mensagens novas desde a última vez que a folha foi aberta. */
  naoLidas?: number;
  mensagensAbertas?: boolean;
  onEncerrar: () => void;
  /** Rótulo visível do botão vermelho (padrão "Encerrar"). */
  rotuloEncerrar?: string;
  /** Nome acessível do botão vermelho (padrão = rótulo). */
  ariaEncerrar?: string;
  /** O botão vermelho abre um diálogo (ex.: desfecho do médico). */
  encerrarAbreDialogo?: boolean;
  /** Botões a mais (médico), antes do Encerrar. */
  extras?: ReactNode;
  /** false: barra some (auto-ocultar; quem esconde é o rodapé da casca); continua no DOM para não perder o foco. */
  visivel?: boolean;
  className?: string;
};

export function BarraChamada({
  micAtivo,
  camAtivo,
  onMic,
  onCam,
  semCamera = false,
  semMic = false,
  podeVirar = false,
  onVirar,
  virando = false,
  onMensagens,
  naoLidas = 0,
  mensagensAbertas = false,
  onEncerrar,
  rotuloEncerrar = "Encerrar",
  ariaEncerrar,
  encerrarAbreDialogo = false,
  extras,
  visivel = true,
  className = "",
}: BarraChamadaProps) {
  return (
    <div
      role="toolbar"
      aria-label="Controles da chamada"
      data-sem-alternar
      data-visivel={visivel ? "sim" : "nao"}
      className={`bpc-doca bpc-vidro ${className}`}
    >
      <BotaoChamada
        rotulo="Mudo"
        aria={semMic ? "Microfone indisponível: tentar de novo" : micAtivo ? "Silenciar microfone" : "Ativar microfone"}
        pressionado={!micAtivo}
        destaque={!micAtivo && !semMic}
        onClick={onMic}
        atalho="M"
      >
        {micAtivo && !semMic ? <Mic aria-hidden /> : <MicOff aria-hidden />}
      </BotaoChamada>

      <BotaoChamada
        rotulo="Câmera"
        aria={semCamera ? "Câmera indisponível: tentar de novo" : camAtivo ? "Desligar câmera" : "Ligar câmera"}
        pressionado={!camAtivo}
        destaque={!camAtivo && !semCamera}
        onClick={onCam}
        atalho="V"
      >
        {camAtivo && !semCamera ? <Video aria-hidden /> : <VideoOff aria-hidden />}
      </BotaoChamada>

      {podeVirar && onVirar ? (
        <BotaoChamada
          rotulo="Virar"
          aria="Trocar câmera (frontal ou traseira)"
          desabilitado={virando || !camAtivo}
          onClick={onVirar}
        >
          <SwitchCamera className={virando ? "animate-spin [animation-duration:1.2s]" : ""} aria-hidden />
        </BotaoChamada>
      ) : null}

      {onMensagens ? (
        <BotaoChamada
          rotulo="Mensagens"
          aria={naoLidas > 0 ? `Mensagens, ${naoLidas} ${naoLidas === 1 ? "nova" : "novas"}` : "Abrir mensagens"}
          expandido={mensagensAbertas}
          ativo={mensagensAbertas}
          abreDialogo
          onClick={onMensagens}
          selo={naoLidas}
        >
          <MessageCircle aria-hidden />
        </BotaoChamada>
      ) : null}

      {extras}

      <div className="bpc-item">
        <button
          type="button"
          onClick={onEncerrar}
          aria-label={ariaEncerrar ?? rotuloEncerrar}
          aria-haspopup={encerrarAbreDialogo ? "dialog" : undefined}
          title={ariaEncerrar ?? rotuloEncerrar}
          className="bpc-botao bpc-encerrar"
        >
          <Phone aria-hidden className="bpc-fone-desligar" />
        </button>
        <span className="bpc-rotulo" aria-hidden>
          {rotuloEncerrar}
        </span>
      </div>
    </div>
  );
}

/** Botão redondo da barra (52 px no celular, 56 px no computador), com rótulo embaixo. */
export function BotaoChamada({
  rotulo,
  aria,
  onClick,
  children,
  pressionado,
  expandido,
  abreDialogo = false,
  destaque = false,
  ativo = false,
  desabilitado = false,
  selo = 0,
  atalho,
}: {
  rotulo: string;
  aria?: string;
  onClick: () => void;
  children: ReactNode;
  /** Botão de liga/desliga (aria-pressed). */
  pressionado?: boolean;
  expandido?: boolean;
  abreDialogo?: boolean;
  /** Estado "desligado" (microfone/câmera): botão em tinta escura, como na sala do médico. */
  destaque?: boolean;
  /** Recurso ligado (ex.: compartilhando a tela, mensagens abertas): botão na cor da marca. */
  ativo?: boolean;
  desabilitado?: boolean;
  /** Número no selo (0 = sem selo). */
  selo?: number;
  /** Tecla de atalho mostrada no title (computador). */
  atalho?: string;
}) {
  const nome = aria ?? rotulo;
  return (
    <div className="bpc-item">
      <button
        type="button"
        onClick={onClick}
        disabled={desabilitado}
        aria-label={nome}
        aria-pressed={pressionado}
        aria-expanded={expandido}
        aria-haspopup={abreDialogo ? "dialog" : undefined}
        aria-keyshortcuts={atalho}
        title={atalho ? `${nome} (${atalho})` : nome}
        className={`bpc-botao ${destaque ? "bpc-desligado" : ativo ? "bpc-ativo" : ""}`}
      >
        {children}
        {selo > 0 ? (
          <span aria-hidden className="bpc-selo-numero">
            {selo > 9 ? "9+" : selo}
          </span>
        ) : null}
      </button>
      <span className="bpc-rotulo" aria-hidden>
        {rotulo}
      </span>
    </div>
  );
}
