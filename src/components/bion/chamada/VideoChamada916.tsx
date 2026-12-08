"use client";

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Shield, VideoOff, Wifi, WifiOff } from "lucide-react";
import { cantoAposArrasto, foiArrasto, type CantoPip } from "@/components/bion/chamada/pip-cantos";
import { poppinsPaciente } from "@/components/bion/paciente/inicio/fonte-paciente";
import "./chamada-paciente.css";

/**
 * Casca de vídeo da chamada do PACIENTE (só props; o ChamadaPaciente é o
 * único usuário). Mesmo padrão visual da sala do médico (SalaMedicoTela):
 *
 *  - Palco claro na paleta roxa (escuro no tema escuro) com o vídeo do
 *    médico em tela cheia (object-cover). No celular ocupa 100dvh; no
 *    computador é um cartão arredondado com 20 px de margem, que encolhe
 *    quando o painel de mensagens abre ao lado (`painelAberto`).
 *  - Selo de vidro no topo ("Sala aberta", "Em consulta"…) e avisos de rede.
 *  - Própria câmera numa miniatura arrastável que encaixa nos cantos;
 *    espelhada com a câmera frontal.
 *  - Sem vídeo do médico: avatar com iniciais, nome e o texto de espera.
 *  - Rodapé: pílula com o médico e o tempo de chamada + a barra (`barra`).
 *
 * Avisos e folhas entram por `avisos` e `children`. Os <video> recebem o
 * srcObject de fora (refs) e mantêm autoPlay/playsInline/muted de antes.
 */
export type QualidadeChamada = "boa" | "fraca" | "ruim";

export type VideoChamada916Props = {
  videoRemotoRef: RefObject<HTMLVideoElement | null>;
  videoLocalRef: RefObject<HTMLVideoElement | null>;
  /** Há mídia do outro (stream remoto chegou). */
  remotoPronto: boolean;
  camAtivo: boolean;
  /** Câmera frontal: espelha o PiP (desligue na traseira e no compartilhamento de tela). */
  espelharLocal: boolean;
  /** Sem câmera local (só áudio ou permissão negada). */
  semCameraLocal?: boolean;
  rotuloLocal?: string;
  contraparteNome: string;
  contraparteDetalhe?: string;
  /** Iniciais do avatar quando não há vídeo do outro. */
  iniciais: string;
  /** "MM:SS" desde que conectou; null mostra o estado no lugar do tempo. */
  tempo?: string | null;
  conectado: boolean;
  qualidade?: QualidadeChamada;
  reconectando?: boolean;
  /** Selo do topo (ex.: { texto: "Sala aberta" }); `online` acende o ponto verde. */
  selo: { texto: string; online?: boolean };
  /** Texto no lugar do vídeo do outro. Ex.: { titulo: "O médico vai entrar em instantes" }. */
  espera: { titulo: string; detalhe?: string; animar?: boolean; online?: boolean };
  /** Topo e barra visíveis (auto-ocultar de useAtalhosChamada). */
  overlaysVisiveis?: boolean;
  /**
   * Conectado, mas o médico não manda mídia (PR #286: `conectadoSemMidiaRemota`).
   * Mostra o estado "O médico está sem câmera" mesmo com `remotoPronto` false.
   */
  semMidiaRemota?: boolean;
  /** Painel de mensagens aberto (no computador o palco abre espaço à direita). */
  painelAberto?: boolean;
  /** Handlers do contêiner (toque mostra/oculta). */
  handlers?: {
    onPointerUp?: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove?: (e: ReactPointerEvent<HTMLElement>) => void;
  };
  /** Avisos fixos sob o selo (ex.: AlertaMidia). */
  avisos?: ReactNode;
  /** Barra de botões (ex.: <BarraChamada/>), presa embaixo, sob a pílula. */
  barra?: ReactNode;
  /** Folhas e diálogos (ficam dentro do palco). */
  children?: ReactNode;
};

export function VideoChamada916({
  videoRemotoRef,
  videoLocalRef,
  remotoPronto,
  camAtivo,
  espelharLocal,
  semCameraLocal = false,
  rotuloLocal = "Você",
  contraparteNome,
  contraparteDetalhe,
  iniciais,
  tempo,
  conectado,
  qualidade = "boa",
  reconectando = false,
  selo,
  espera,
  semMidiaRemota = false,
  overlaysVisiveis = true,
  painelAberto = false,
  handlers,
  avisos,
  barra,
  children,
}: VideoChamada916Props) {
  const remotoComVideo = useVideoRemotoAtivo(videoRemotoRef, remotoPronto);
  const fundoRef = useRef<HTMLVideoElement>(null);

  // Fundo desfocado: o mesmo stream do outro, mudo (aparece nas bordas
  // quando o vídeo não cobre tudo). rAF: o srcObject do vídeo principal é
  // posto pelo efeito do pai, que roda depois deste.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const fundo = fundoRef.current;
      if (fundo) fundo.srcObject = remotoPronto ? (videoRemotoRef.current?.srcObject ?? null) : null;
    });
    return () => cancelAnimationFrame(id);
  }, [remotoPronto, remotoComVideo, videoRemotoRef]);

  const mostrarVideoRemoto = remotoPronto && remotoComVideo;
  const oculto = overlaysVisiveis ? "" : "bpc-oculto";

  return (
    <div className={`bpc ${poppinsPaciente.variable}`} data-painel={painelAberto ? "aberto" : "fechado"}>
      <section aria-label={`Chamada com ${contraparteNome}`} {...handlers} className="bpc-palco">
        <video
          ref={fundoRef}
          aria-hidden
          tabIndex={-1}
          autoPlay
          muted
          playsInline
          className="bpc-video-fundo"
          style={{ opacity: mostrarVideoRemoto ? 0.5 : 0 }}
        />
        {/* Vídeo do outro, tela cheia. Sempre no DOM: o áudio sai por aqui. */}
        <video
          ref={videoRemotoRef}
          autoPlay
          playsInline
          aria-label={`Vídeo de ${contraparteNome}`}
          className="bpc-video-remoto"
          style={{ opacity: mostrarVideoRemoto ? 1 : 0 }}
        />
        {/* Sombra leve para o vidro do topo e da barra sobre o vídeo */}
        {mostrarVideoRemoto ? (
          <>
            <div aria-hidden className="bpc-escurece-topo" style={{ opacity: overlaysVisiveis ? 1 : 0 }} />
            <div aria-hidden className="bpc-escurece-base" style={{ opacity: overlaysVisiveis ? 1 : 0 }} />
          </>
        ) : null}

        {!mostrarVideoRemoto ? (
          <Espera
            iniciais={iniciais}
            nome={contraparteNome}
            titulo={espera.titulo}
            detalhe={espera.detalhe}
            animar={espera.animar ?? true}
            online={espera.online ?? false}
            camDesligadaDoOutro={semMidiaRemota || (remotoPronto && !remotoComVideo)}
          />
        ) : null}

        {/* Topo: selo da sala (some com o auto-ocultar) */}
        <header className={`bpc-topo ${oculto}`}>
          <div className="bpc-selo bpc-vidro" title="Chamada criptografada de ponta a ponta">
            <Shield aria-hidden />
            <span>{selo.texto}</span>
            {selo.online ? <span aria-hidden className="bpc-ponto bpc-ponto-on" /> : null}
            <span className="sr-only">. Chamada criptografada de ponta a ponta</span>
          </div>
        </header>

        {/* Rede e avisos: ficam visíveis mesmo com o topo oculto */}
        <AvisosChamada conectado={conectado} qualidade={qualidade} reconectando={reconectando}>
          {avisos}
        </AvisosChamada>

        <PipLocal
          videoLocalRef={videoLocalRef}
          camAtivo={camAtivo}
          espelhar={espelharLocal}
          semCamera={semCameraLocal}
          rotulo={rotuloLocal}
          barraVisivel={overlaysVisiveis}
        />

        <div className={`bpc-rodape ${oculto}`}>
          <InfoChamada
            nome={contraparteNome}
            detalhe={contraparteDetalhe}
            iniciais={iniciais}
            tempo={tempo}
            conectado={conectado}
            qualidade={reconectando ? "ruim" : qualidade}
          />
          {barra}
        </div>
        <p className={`bpc-atalhos bpc-vidro ${oculto}`} aria-hidden>
          Atalhos: <kbd>M</kbd> microfone · <kbd>V</kbd> câmera
        </p>

        {children}
      </section>
    </div>
  );
}

/** Pílula de baixo (como a do médico): médico, especialidade e tempo de chamada. */
function InfoChamada({
  nome,
  detalhe,
  iniciais,
  tempo,
  conectado,
  qualidade,
}: {
  nome: string;
  detalhe?: string;
  iniciais: string;
  tempo?: string | null;
  conectado: boolean;
  qualidade: QualidadeChamada;
}) {
  return (
    <div className="bpc-info bpc-vidro">
      <span aria-hidden className="bpc-info-avatar">
        {iniciais || "?"}
      </span>
      <span className="bpc-info-texto">
        <span className="bpc-info-nome">{nome}</span>
        {detalhe ? <span className="bpc-info-detalhe">{detalhe}</span> : null}
      </span>
      {tempo ? (
        <span className="bpc-info-tempo" aria-label={`Tempo de chamada ${tempo}`}>
          <span aria-hidden className={`bpc-rec ${conectado && qualidade === "boa" ? "" : "bpc-rec-fraca"}`} />
          {tempo}
        </span>
      ) : (
        <span className="bpc-info-espera">{conectado ? "Conectado" : "Aguardando"}</span>
      )}
    </div>
  );
}

/** Vídeo do outro desligado (track mudo / sem vídeo): mostra o avatar no lugar da tela preta. */
function useVideoRemotoAtivo(ref: RefObject<HTMLVideoElement | null>, remotoPronto: boolean): boolean {
  const [ativo, setAtivo] = useState(true);
  useEffect(() => {
    if (!remotoPronto) return;
    let stream: MediaStream | null = null;
    let track: MediaStreamTrack | undefined;
    const ler = () => {
      const v = stream?.getVideoTracks()[0];
      if (v !== track) {
        track?.removeEventListener("mute", ler);
        track?.removeEventListener("unmute", ler);
        track = v;
        track?.addEventListener("mute", ler);
        track?.addEventListener("unmute", ler);
      }
      setAtivo(!!v && v.readyState === "live" && !v.muted);
    };
    // rAF: o srcObject é posto pelo efeito do pai (roda depois deste).
    const id = requestAnimationFrame(() => {
      const s = ref.current?.srcObject;
      if (!(s instanceof MediaStream)) return;
      stream = s;
      ler();
      stream.addEventListener("addtrack", ler);
      stream.addEventListener("removetrack", ler);
    });
    return () => {
      cancelAnimationFrame(id);
      stream?.removeEventListener("addtrack", ler);
      stream?.removeEventListener("removetrack", ler);
      track?.removeEventListener("mute", ler);
      track?.removeEventListener("unmute", ler);
    };
  }, [ref, remotoPronto]);
  return remotoPronto ? ativo : false;
}

function Espera({
  iniciais,
  nome,
  titulo,
  detalhe,
  animar,
  online,
  camDesligadaDoOutro,
}: {
  iniciais: string;
  nome: string;
  titulo: string;
  detalhe?: string;
  animar: boolean;
  online: boolean;
  camDesligadaDoOutro: boolean;
}) {
  return (
    <div className="bpc-espera">
      <div className="bpc-espera-avatar-caixa">
        {animar && !camDesligadaDoOutro ? (
          <>
            <span aria-hidden className="bpc-onda" />
            <span aria-hidden className="bpc-onda bpc-onda-2" />
          </>
        ) : null}
        <div className="bpc-espera-avatar" aria-hidden>
          {camDesligadaDoOutro ? <VideoOff /> : iniciais || "?"}
        </div>
      </div>
      <p className="bpc-espera-nome">{nome}</p>
      <div role="status" aria-live="polite" className="flex flex-col items-center gap-1.5">
        {camDesligadaDoOutro ? (
          <>
            <p className="bpc-espera-estado">
              <span aria-hidden className={`bpc-ponto ${online ? "bpc-ponto-on" : ""}`} />
              O médico está sem câmera
            </p>
            <p className="bpc-espera-detalhe">{detalhe || "A chamada está conectada, mas não está chegando imagem nem som de lá."}</p>
          </>
        ) : (
          <>
            <p className="bpc-espera-estado">
              <span aria-hidden className={`bpc-ponto ${online ? "bpc-ponto-on" : ""} ${animar ? "bpc-ponto-pulsa" : ""}`} />
              {titulo}
            </p>
            {detalhe ? <p className="bpc-espera-detalhe">{detalhe}</p> : null}
          </>
        )}
      </div>
    </div>
  );
}

/** Aviso de rede (reconectando/instável/fraca) + avisos de fora, sob o selo. */
function AvisosChamada({
  conectado,
  qualidade,
  reconectando,
  children,
}: {
  conectado: boolean;
  qualidade: QualidadeChamada;
  reconectando: boolean;
  children?: ReactNode;
}) {
  // Conexão boa não ocupa espaço (o ponto do tempo já diz). Problema fica sempre visível.
  const problema = reconectando || (conectado && qualidade !== "boa");
  if (!problema && !children) return null;
  const grave = reconectando || qualidade === "ruim";
  const texto = reconectando
    ? "Reconectando… a chamada volta sozinha em instantes."
    : qualidade === "ruim"
      ? "Conexão instável: o vídeo pode travar."
      : "Conexão fraca: a imagem pode perder qualidade.";
  return (
    <div className="bpc-avisos" data-sem-alternar>
      {problema ? (
        <p role="status" aria-live="polite" className={`bpc-chip ${grave ? "bpc-chip-grave" : "bpc-chip-alerta"}`}>
          {grave ? <WifiOff aria-hidden /> : <Wifi aria-hidden />}
          {texto}
        </p>
      ) : null}
      {children}
    </div>
  );
}

function PipLocal({
  videoLocalRef,
  camAtivo,
  espelhar,
  semCamera,
  rotulo,
  barraVisivel,
}: {
  videoLocalRef: RefObject<HTMLVideoElement | null>;
  camAtivo: boolean;
  espelhar: boolean;
  semCamera: boolean;
  rotulo: string;
  barraVisivel: boolean;
}) {
  const [canto, setCanto] = useState<CantoPip>("sup-dir");
  const [arraste, setArraste] = useState<{ dx: number; dy: number } | null>(null);
  const inicio = useRef<{ x: number; y: number; t: number; px: number; py: number; vx: number; vy: number } | null>(null);
  const caixa = useRef<HTMLDivElement>(null);

  const aoDescer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    inicio.current = { x: e.clientX, y: e.clientY, t: performance.now(), px: e.clientX, py: e.clientY, vx: 0, vy: 0 };
  };
  const aoMover = (e: ReactPointerEvent<HTMLDivElement>) => {
    const i = inicio.current;
    if (!i) return;
    const agora = performance.now();
    const dt = Math.max(1, agora - i.t);
    i.vx = (e.clientX - i.px) / dt;
    i.vy = (e.clientY - i.py) / dt;
    i.px = e.clientX;
    i.py = e.clientY;
    i.t = agora;
    const dx = e.clientX - i.x;
    const dy = e.clientY - i.y;
    if (arraste || foiArrasto(dx, dy)) setArraste({ dx, dy });
  };
  const aoSubir = () => {
    const i = inicio.current;
    inicio.current = null;
    if (!i || !arraste) {
      setArraste(null);
      return;
    }
    const el = caixa.current;
    const tela = el?.parentElement?.getBoundingClientRect();
    const r = el?.getBoundingClientRect();
    if (el && tela && r) {
      const cx = r.left + r.width / 2 - tela.left;
      const cy = r.top + r.height / 2 - tela.top;
      setCanto(cantoAposArrasto(canto, cx, cy, tela.width, tela.height, i.vx, i.vy));
    }
    setArraste(null);
  };

  const mover = (para: CantoPip) => setCanto(para);

  return (
    <div
      ref={caixa}
      role="group"
      aria-label={`${rotulo}: sua câmera. Arraste para mudar de canto.`}
      tabIndex={0}
      data-sem-alternar
      onPointerDown={aoDescer}
      onPointerMove={aoMover}
      onPointerUp={aoSubir}
      onPointerCancel={aoSubir}
      onKeyDown={(e) => {
        // Teclado: setas levam o quadrinho para o canto daquele lado.
        const [v, h] = canto.split("-");
        if (e.key === "ArrowLeft") mover(`${v}-esq` as CantoPip);
        else if (e.key === "ArrowRight") mover(`${v}-dir` as CantoPip);
        else if (e.key === "ArrowUp") mover(`sup-${h}` as CantoPip);
        else if (e.key === "ArrowDown") mover(`inf-${h}` as CantoPip);
        else return;
        e.preventDefault();
      }}
      style={arraste ? { transform: `translate(${arraste.dx}px, ${arraste.dy}px)` } : undefined}
      data-canto={canto}
      data-barra={barraVisivel ? "on" : "off"}
      data-arrastando={arraste ? "true" : undefined}
      className="bpc-pip"
    >
      <video
        ref={videoLocalRef}
        autoPlay
        muted
        playsInline
        aria-label="Sua câmera"
        className={`${espelhar ? "-scale-x-100" : ""} ${camAtivo && !semCamera ? "" : "hidden"}`}
      />
      {!camAtivo || semCamera ? (
        <div className="bpc-pip-off">
          <VideoOff aria-hidden />
          <span>{semCamera ? "Câmera indisponível" : "Câmera desligada"}</span>
        </div>
      ) : null}
      <span className="bpc-pip-rotulo">{rotulo}</span>
    </div>
  );
}
