"use client";

import { tipoDaConsulta } from "./tipo-atendimento-ui";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowLeft, Clock, MonitorUp, MonitorX, Phone, WifiOff, X } from "lucide-react";
import { conectadoSemMidiaRemota, textoForaDaJanela, textoSemMidiaRemota } from "@/lib/teleconsulta-logica";
import { ConsultaNaoEncontrada, ErroSalaFatal } from "@/components/bion/consulta/SalaConsultaTela";
import { ConsultaPainelLateral } from "@/components/bion/consulta/PainelLateral";
import { AlertaMidia } from "@/components/bion/consulta/AlertaMidia";
import { useSalaConsulta, type SalaConsulta } from "@/components/bion/consulta/useSalaConsulta";
import { BarraChamada, BotaoChamada } from "@/components/bion/chamada/BarraChamada";
import { podeCompartilharTelaAqui } from "@/components/bion/chamada/compartilhar-tela";
import { VideoChamada916 } from "@/components/bion/chamada/VideoChamada916";
import { useAtalhosChamada } from "@/components/bion/chamada/useAtalhosChamada";
import { useCamerasDisponiveis } from "@/components/bion/chamada/useCamerasDisponiveis";
import { PedidosMedicao } from "./PedidosMedicao";
import { EsperaMedicoPainel } from "./EsperaMedicoPainel";
import { useRecarregarEstado } from "./useRemarcacaoComMulta";
import { ModalBion } from "@/components/bion/ModalBion";
import { poppinsPaciente } from "./inicio/fonte-paciente";
import "@/components/bion/chamada/chamada-paciente.css";

/**
 * Sala de teleconsulta do PACIENTE: tela cheia estilo ligação, no mesmo
 * padrão visual da sala do médico (palco claro, vidro, pílula de info e
 * botões redondos; estilos em chamada/chamada-paciente.css).
 * Toda a lógica (janela, presença, saída, alertas, chat) continua em
 * useSalaConsulta/useTeleconsulta; aqui é só a casca. O paciente só SAI
 * da chamada (não encerra a consulta). O admin nunca chega aqui: o roteador
 * (Consulta.tsx) o manda para Agendamentos (RedirecionaAdminSala).
 */
export function ChamadaPaciente({
  onEnd,
  consultaId,
}: {
  onEnd: () => void;
  consultaId?: string;
}) {
  const sala = useSalaConsulta({ role: "paciente", consultaId, onEnd });
  if (sala.tele.naoEncontrada) return <ConsultaNaoEncontrada role="paciente" />;
  // M16: 401/402/403 no polling — o motor parou; a tela mostra a orientação
  // (sessão expirada/pagamento) em vez de "o médico vai entrar em instantes".
  if (sala.tele.erroSala) return <ErroSalaFatal erro={sala.tele.erroSala} onVoltar={onEnd} />;
  return <TelaChamadaPaciente sala={sala} onEnd={onEnd} />;
}

/**
 * B43: desfaz o fmtValorBRL do store ("R$ 150" / "R$ 149,90") para
 * centavos, para o painel de espera saber se é retorno grátis (valor 0).
 * Se não der para interpretar, devolve undefined e o painel mantém o
 * comportamento de antes.
 */
function valorConsultaCentavosDe(valor: string | undefined): number | undefined {
  if (!valor) return undefined;
  const n = Number(valor.replace("R$", "").trim().replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : undefined;
}

/** "MM:SS" (ou "H:MM:SS") desde a primeira vez que a chamada conectou. */
function useTempoDeChamada(conectado: boolean): string | null {
  const [comecou, setComecou] = useState(false);
  const [segundos, setSegundos] = useState(0);
  // Primeira conexão: marca o início (ajuste no render, sem efeito em cascata).
  if (conectado && !comecou) setComecou(true);
  useEffect(() => {
    if (!comecou) return;
    const t0 = Date.now();
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [comecou]);
  if (!comecou) return null;
  const s = Math.max(0, segundos);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Botão de compartilhar tela só no computador (relê se o ponteiro principal mudar). */
function usePodeCompartilharTela(): boolean {
  return useSyncExternalStore(
    (avisar) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const mq = window.matchMedia("(pointer: fine)");
      mq.addEventListener?.("change", avisar);
      return () => mq.removeEventListener?.("change", avisar);
    },
    podeCompartilharTelaAqui,
    () => false,
  );
}

/** Texto no lugar do vídeo do médico, conforme o estado da sala. */
function textoEspera(t: SalaConsulta["tele"]): { titulo: string; detalhe?: string; animar: boolean; online?: boolean } {
  if (t.status === "encerrada") {
    return { titulo: "Consulta encerrada", detalhe: "A chamada terminou. Toque em Sair para voltar ao início.", animar: false };
  }
  if (t.outroSaiu) {
    return { titulo: "O médico saiu da chamada", detalhe: "A sala continua aberta. Ele pode voltar em instantes.", animar: true };
  }
  // Conectado, mas o médico não manda mídia (sem câmera/microfone): não é "conectando".
  if (conectadoSemMidiaRemota(t)) return { ...textoSemMidiaRemota("paciente"), animar: false, online: true };
  if (t.status === "conectando-p2p" || t.outroOnline) {
    return { titulo: "Conectando com o médico…", detalhe: "Só um instante.", animar: true, online: true };
  }
  return {
    titulo: "O médico vai entrar em instantes",
    detalhe: "Fique nesta tela. A consulta começa aqui mesmo.",
    animar: true,
  };
}

/** Selo do topo: em que pé está a sala (mesmos estados do texto de espera). */
function textoSelo(t: SalaConsulta["tele"]): { texto: string; online?: boolean } {
  if (t.status === "encerrada") return { texto: "Consulta encerrada" };
  if (t.status === "conectado") return { texto: "Em consulta", online: true };
  if (t.status === "conectando-p2p" || t.outroOnline) return { texto: "Médico na sala", online: true };
  return { texto: "Sala aberta" };
}

/** Casca visual (separada para poder ser montada com dados de teste). */
export function TelaChamadaPaciente({
  sala,
  onEnd,
}: {
  sala: SalaConsulta;
  onEnd: () => void;
}) {
  const { tele } = sala;
  const conectado = tele.status === "conectado";
  const recarregarEstado = useRecarregarEstado();
  const tempo = useTempoDeChamada(conectado);
  const qtdCameras = useCamerasDisponiveis(tele.localPronto);
  const podeCompartilhar = usePodeCompartilharTela();
  const [mensagensAbertas, setMensagensAbertas] = useState(false);
  const [virando, setVirando] = useState(false);
  const [confirmarSair, setConfirmarSair] = useState(false);
  const [alertaFechado, setAlertaFechado] = useState<string | null>(null);

  // Mensagens novas do médico desde a última vez que a folha ficou aberta.
  const [lidasAte, setLidasAte] = useState(0);
  const recebidas = useMemo(() => tele.chat.filter((m) => !m.minha).length, [tele.chat]);
  const naoLidas = mensagensAbertas ? 0 : Math.max(0, recebidas - lidasAte);

  // Só áudio (câmera negada ou indisponível) ou sem mídia nenhuma.
  // semVideo/semAudio vêm do motor (track caiu ou a captura inicial falhou):
  // desde o M15 os botões NÃO desabilitam mais neste estado — eles viram a
  // ação de recaptura ("tentar de novo") do motor. As marcas seguem servindo
  // para esconder o vídeo local que não existe (VideoChamada916).
  const semCamera = tele.semVideo || (!!tele.erroMidia && !tele.streamLocalRef.current?.getVideoTracks().length);
  const semMic = tele.semAudio;
  const atalhos = useAtalhosChamada({
    onMic: sala.toggleMicLocal,
    onCam: sala.toggleCamLocal,
    podeOcultar: conectado && tele.remotoPronto && !mensagensAbertas && !tele.reconectando,
    ativo: !mensagensAbertas,
  });

  const abrirMensagens = () => {
    sala.setAba("chat");
    setLidasAte(recebidas);
    setMensagensAbertas(true);
  };
  const fecharMensagens = () => {
    setLidasAte(recebidas);
    setMensagensAbertas(false);
  };

  const virar = async () => {
    if (virando) return;
    setVirando(true);
    try {
      await tele.trocarCamera();
    } finally {
      setVirando(false);
    }
  };

  // Sala fora da janela (409): aviso no mesmo visual, com Voltar.
  if (sala.salaForaDaJanela) {
    return <ForaDaJanela916 textos={textoForaDaJanela(sala.salaForaDaJanela, Date.now())} onVoltar={onEnd} />;
  }

  const especialidade = sala.consultaAtual?.especialidade;
  const alerta = tele.erroMidia && alertaFechado !== tele.erroMidia ? tele.erroMidia : null;

  return (
    <div className="bpp-animar bpp-chamada contents">
    <VideoChamada916
      videoRemotoRef={sala.videoRemotoRef}
      videoLocalRef={sala.videoLocalRef}
      remotoPronto={tele.remotoPronto}
      camAtivo={tele.camAtivo}
      espelharLocal={!tele.cameraTraseira && !tele.compartilhando}
      semCameraLocal={semCamera}
      contraparteNome={sala.contraparteNome}
      contraparteDetalhe={`${especialidade ? `${especialidade} · ` : ""}${tipoDaConsulta(sala.consultaAtual) ?? "Teleconsulta"}`}
      iniciais={sala.iniciais(sala.contraparteNome)}
      tempo={tempo}
      conectado={conectado}
      selo={textoSelo(tele)}
      painelAberto={mensagensAbertas}
      qualidade={tele.qualidade}
      reconectando={tele.reconectando}
      espera={textoEspera(tele)}
      semMidiaRemota={conectadoSemMidiaRemota(tele)}
      overlaysVisiveis={atalhos.visivel}
      handlers={atalhos.handlers}
      avisos={
        alerta || tele.compartilhando || tele.conexaoInstavel ? (
          <>
            {tele.conexaoInstavel ? (
              <p role="status" aria-live="polite" className="bpc-chip bpc-chip-alerta">
                <WifiOff aria-hidden /> Conexão instável — a sala não está respondendo. Tentando de novo…
              </p>
            ) : null}
            {tele.compartilhando ? (
              <p role="status" aria-live="polite" className="bpc-chip bpc-chip-marca">
                <MonitorUp aria-hidden /> Você está compartilhando a tela
              </p>
            ) : null}
            {alerta ? (
              <div className="bpc-alerta">
                <AlertaMidia mensagem={alerta} />
                <button
                  type="button"
                  onClick={() => setAlertaFechado(alerta)}
                  aria-label="Fechar aviso de câmera e microfone"
                  className="bpc-alerta-fechar"
                >
                  <X aria-hidden />
                </button>
              </div>
            ) : null}
          </>
        ) : null
      }
      barra={
        <BarraChamada
          micAtivo={tele.micAtivo}
          camAtivo={tele.camAtivo}
          semCamera={semCamera}
          semMic={semMic}
          onMic={sala.toggleMicLocal}
          onCam={sala.toggleCamLocal}
          podeVirar={qtdCameras > 1 && tele.localPronto && !semCamera}
          onVirar={() => void virar()}
          virando={virando}
          onMensagens={abrirMensagens}
          naoLidas={naoLidas}
          mensagensAbertas={mensagensAbertas}
          onEncerrar={() => setConfirmarSair(true)}
          rotuloEncerrar="Sair"
          ariaEncerrar="Sair da chamada"
          encerrarAbreDialogo
          extras={
            podeCompartilhar ? (
              <BotaoChamada
                rotulo={tele.compartilhando ? "Parar" : "Tela"}
                aria={tele.compartilhando ? "Parar de compartilhar a tela" : "Compartilhar tela"}
                pressionado={tele.compartilhando}
                ativo={tele.compartilhando}
                onClick={() => void sala.toggleTela()}
              >
                {tele.compartilhando ? <MonitorX aria-hidden /> : <MonitorUp aria-hidden />}
              </BotaoChamada>
            ) : undefined
          }
          visivel={atalhos.visivel}
        />
      }
    >
      {/* Pedido de medidas do médico chega durante a chamada: faixa no topo do vídeo. */}
      {sala.consultaAtual?.id && (
        <div className="bpc-pedidos">
          <PedidosMedicao consultaId={sala.consultaAtual.id} variante="chamada" />
        </div>
      )}
      {/* Espera do médico (10 min): contagem e, se ele não entrar, cancelar ou remarcar. */}
      <EsperaMedicoPainel
        consultaId={sala.consultaAtual?.id}
        valorConsultaCentavos={valorConsultaCentavosDe(sala.consultaAtual?.valor)}
        medicoConectado={conectado && tele.remotoPronto}
        onSair={onEnd}
        onSairDaChamada={sala.sairDaSala}
        onResolvida={() => void recarregarEstado()}
      />
      {/* Arquivos anexados pela aba Exames da folha (mesmo fluxo de antes). */}
      <input
        aria-label="Anexar arquivo"
        ref={sala.fileRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          sala.enviarArquivo(e.target.files);
          e.target.value = "";
        }}
      />
      {/* Sair pede confirmação (como o médico já tem modal de escolha): o toque
          acidental não derruba a chamada — o médico vê "Paciente saiu" e pode
          ficar esperando o retorno. */}
      <ModalBion
        aberto={confirmarSair}
        onFechar={() => setConfirmarSair(false)}
        titulo="Sair da chamada?"
        largura="max-w-sm"
        className="bpc-modal"
        overlay="bg-[#0e0820]/55 backdrop-blur-sm"
      >
        <div className="bpc-cartao">
          <div className="bpc-cartao-icone" aria-hidden>
            <Phone className="bpc-fone-desligar" />
          </div>
          <h2>Sair da chamada?</h2>
          <p>
            O médico verá que você saiu da chamada e pode ficar esperando o seu retorno. A consulta continua
            aberta e você pode voltar enquanto ela durar.
          </p>
          <div className="bpc-cartao-acoes">
            <button type="button" onClick={() => setConfirmarSair(false)} className="bpc-acao bpc-acao-secundaria">
              Continuar na chamada
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmarSair(false);
                sala.sairDaSala();
              }}
              className="bpc-acao bpc-acao-sair"
            >
              Sair da chamada
            </button>
          </div>
        </div>
      </ModalBion>
      <FolhaMensagens aberta={mensagensAbertas} onFechar={fecharMensagens} contraparteNome={sala.contraparteNome}>
        <ConsultaPainelLateral
          role="paciente"
          soMensagens
          aba={sala.aba}
          setAba={sala.setAba}
          anamneseAtual={sala.anamneseAtual}
          contraparteNome={sala.contraparteNome}
          sessaoNome={sala.sessao.nome}
          dadosPaciente={sala.dadosPaciente}
          anotacoes={sala.anotacoes}
          setAnotacoes={sala.setAnotacoes}
          arquivos={sala.arquivos}
          chatMsgs={tele.chat}
          chatInput={sala.chatInput}
          setChatInput={sala.setChatInput}
          enviarChat={sala.enviarChat}
          onAnexarExame={() => sala.fileRef.current?.click()}
          inserirModeloResumo={sala.inserirModeloResumo}
        />
      </FolhaMensagens>
    </VideoChamada916>
    </div>
  );
}

/**
 * Painel da consulta (abre na aba Chat): folha de baixo no celular e painel
 * ao lado do palco no computador, como o painel da sala do médico.
 * Esc, o X ou tocar fora fecha.
 */
function FolhaMensagens({
  aberta,
  onFechar,
  contraparteNome,
  children,
}: {
  aberta: boolean;
  onFechar: () => void;
  contraparteNome: string;
  children: React.ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={aberta} onOpenChange={(o) => !o && onFechar()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="bpc-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={`bpc-folha ${poppinsPaciente.variable} data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom lg:data-[state=open]:slide-in-from-right data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom lg:data-[state=closed]:slide-out-to-right`}
        >
          <span aria-hidden className="bpc-folha-alca" />
          <div className="bpc-folha-topo">
            <div className="min-w-0">
              <DialogPrimitive.Title className="bpc-folha-titulo">Mensagens da consulta</DialogPrimitive.Title>
              <p className="bpc-folha-sub truncate">Com {contraparteNome}</p>
            </div>
            <DialogPrimitive.Close aria-label="Fechar mensagens" className="bpc-folha-fechar">
              <X aria-hidden />
            </DialogPrimitive.Close>
          </div>
          <div className="bpc-folha-corpo">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Sala fora da janela: "A sala abre às HH:MM" / "A sala já fechou" + Voltar. */
function ForaDaJanela916({
  textos,
  onVoltar,
}: {
  textos: { titulo: string; detalhe: string };
  onVoltar: () => void;
}) {
  return (
    <div className={`bpp-chamada bpc bpc-fora ${poppinsPaciente.variable}`}>
      <div role="status" aria-live="polite" className="bpc-cartao">
        <div className="bpc-cartao-icone" aria-hidden>
          <Clock />
        </div>
        <h2>{textos.titulo}</h2>
        <p>{textos.detalhe}</p>
        <button type="button" onClick={onVoltar} className="bpc-acao bpc-acao-principal mt-5 w-full">
          <ArrowLeft aria-hidden /> Voltar
        </button>
      </div>
    </div>
  );
}
