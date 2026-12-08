/**
 * Testes da sala com câmera/microfone TRAVADOS (getUserMedia que nunca
 * responde: pedido de permissão aberto, aparelho sem câmera). Antes da
 * correção, a sala esperava a mídia sem prazo: não anunciava o "entrei",
 * guardava o "entrei" do outro lado para sempre e a chamada parava em
 * "Na sala — conectando mídia…". Agora a negociação segue sem mídia
 * (recvonly) e a mídia que chegar depois entra na conexão existente.
 *
 * Tudo falso (fetch, RTCPeerConnection, MediaStream, navigator); prazos
 * encurtados para milissegundos.
 * Rodar: bun src/lib/teleconsulta-midia-travada.teste.ts
 */
import { ChamadaTeleconsulta, ESTADO_INICIAL, type EstadoChamada } from "./teleconsulta-chamada";
import { AVISO_SEM_MIDIA, controleDuplicado, esperarComPrazo } from "./teleconsulta-logica";

console.info = console.warn = console.error = () => {};

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const a = JSON.stringify(obtido);
  const b = JSON.stringify(esperado);
  if (a === b) ok++;
  else {
    falhas++;
    console.log(`FALHA ${nome}: obtido ${a} — esperado ${b}`);
  }
}
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Falsos ───────────────────────────────────────────────────────────────
let seq = 0;
class TrackFalsa {
  id = `t${++seq}`;
  readyState: "live" | "ended" = "live";
  enabled = true;
  contentHint = "";
  constructor(public kind: "audio" | "video") {}
  stop() {
    this.readyState = "ended";
  }
  getSettings() {
    return {};
  }
  addEventListener() {}
}
class StreamFalso {
  constructor(private tracks: TrackFalsa[] = []) {}
  getTracks() {
    return [...this.tracks];
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === "video");
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === "audio");
  }
  addTrack(t: TrackFalsa) {
    this.tracks.push(t);
  }
  removeTrack(t: TrackFalsa) {
    this.tracks = this.tracks.filter((x) => x !== t);
  }
}

type Direcao = "sendrecv" | "sendonly" | "recvonly" | "inactive";
class TransceiverFalso {
  mid: string | null = null;
  currentDirection: Direcao | null = null;
  trocas: (TrackFalsa | null)[] = [];
  streamsDefinidos = 0;
  sender: { track: TrackFalsa | null; replaceTrack: (t: TrackFalsa | null) => Promise<void>; setStreams: () => void; getParameters: () => object; setParameters: () => Promise<void> };
  receiver: { track: TrackFalsa };
  private _direction: Direcao;
  constructor(
    private pc: PCFalso,
    kind: "audio" | "video",
    direction: Direcao,
    track: TrackFalsa | null,
  ) {
    this._direction = direction;
    this.receiver = { track: new TrackFalsa(kind) };
    const trocas = this.trocas;
    const contarStreams = () => this.streamsDefinidos++;
    this.sender = {
      track,
      async replaceTrack(t) {
        trocas.push(t);
        this.track = t;
      },
      setStreams() {
        contarStreams();
      },
      getParameters: () => ({ encodings: [{}] }),
      setParameters: async () => {},
    };
  }
  get direction() {
    return this._direction;
  }
  set direction(d: Direcao) {
    if (d === this._direction) return;
    this._direction = d;
    this.pc.precisaNegociar();
  }
}
const pcs: PCFalso[] = [];
class PCFalso {
  signalingState: RTCSignalingState = "stable";
  connectionState = "new";
  iceConnectionState = "new";
  localDescription: { type: string; sdp: string; toJSON: () => object } | null = null;
  remoteDescription: object | null = null;
  transceivers: TransceiverFalso[] = [];
  ofertas = 0;
  onnegotiationneeded: (() => unknown) | null = null;
  ontrack: unknown = null;
  onicecandidate: unknown = null;
  onconnectionstatechange: unknown = null;
  oniceconnectionstatechange: unknown = null;
  private agendado = false;
  constructor(public config: object) {
    pcs.push(this);
  }
  precisaNegociar() {
    if (this.agendado) return;
    this.agendado = true;
    setTimeout(() => {
      this.agendado = false;
      void this.onnegotiationneeded?.();
    }, 0);
  }
  addTrack(track: TrackFalsa) {
    this.transceivers.push(new TransceiverFalso(this, track.kind, "sendrecv", track));
    this.precisaNegociar();
  }
  addTransceiver(kind: "audio" | "video", init: { direction: Direcao }) {
    this.transceivers.push(new TransceiverFalso(this, kind, init.direction, null));
    this.precisaNegociar();
  }
  getTransceivers() {
    return this.transceivers;
  }
  getSenders() {
    return this.transceivers.map((t) => t.sender);
  }
  async setLocalDescription() {
    const tipo = this.signalingState === "have-remote-offer" ? "answer" : "offer";
    if (tipo === "offer") this.ofertas++;
    this.localDescription = { type: tipo, sdp: `sdp-${tipo}`, toJSON: () => ({ type: tipo, sdp: `sdp-${tipo}` }) };
    this.signalingState = tipo === "offer" ? "have-local-offer" : "stable";
    if (tipo === "answer") this.negociado();
  }
  async setRemoteDescription(d: { type: string }) {
    this.remoteDescription = d;
    this.signalingState = d.type === "offer" ? "have-remote-offer" : "stable";
    if (d.type === "answer") this.negociado();
  }
  private negociado() {
    this.transceivers.forEach((t, i) => {
      t.mid = String(i);
      t.currentDirection = t.direction;
    });
  }
  async addIceCandidate() {}
  getConfiguration() {
    return this.config;
  }
  setConfiguration(c: object) {
    this.config = c;
  }
  restartIce() {}
  async getStats() {
    return new Map();
  }
  close() {
    this.signalingState = "closed";
  }
}
(globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = PCFalso;
(globalThis as unknown as { MediaStream: unknown }).MediaStream = StreamFalso;

type Post = { acao?: string; tipo?: string; payload?: string };
function montar({
  papel,
  sinaisIniciais,
  getUserMedia,
}: {
  papel: "MEDICO" | "PACIENTE";
  sinaisIniciais: { id: string; tipo: string; payload: string; createdAt: string }[];
  getUserMedia: (c: MediaStreamConstraints) => Promise<StreamFalso>;
}) {
  const posts: Post[] = [];
  const pedidos: MediaStreamConstraints[] = [];
  let primeiro = true;
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    const resp = (status: number, corpo: unknown) =>
      ({ ok: status >= 200 && status < 300, status, json: async () => corpo }) as unknown as Response;
    if (init?.method === "POST") {
      posts.push(JSON.parse(init.body ?? "{}") as Post);
      return resp(200, { ok: true });
    }
    if (String(url).endsWith("/ice")) {
      return resp(200, { iceServers: [{ urls: "stun:teste" }], expiraEm: new Date(Date.now() + 3_600_000).toISOString(), fonte: "teste" });
    }
    const sinais = primeiro ? sinaisIniciais : [];
    primeiro = false;
    return resp(200, {
      agoraServidor: new Date().toISOString(),
      consulta: { id: "c1", status: "confirmada" },
      eu: { id: papel === "MEDICO" ? "med1" : "pac1", papel },
      outroOnline: true,
      canal: null,
      sinais,
    });
  }) as unknown as typeof fetch;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) teste",
      maxTouchPoints: 0,
      mediaDevices: {
        getUserMedia: (c: MediaStreamConstraints) => {
          pedidos.push(c);
          return getUserMedia(c);
        },
        enumerateDevices: async () => [],
      },
    },
  });
  pcs.length = 0;
  const local = { current: null as MediaStream | null };
  const remoto = { current: null as MediaStream | null };
  let estado: EstadoChamada = ESTADO_INICIAL;
  const chamada = new ChamadaTeleconsulta("c1", local, remoto, (e) => (estado = e));
  const interno = chamada as unknown as Record<string, unknown>;
  interno.prazosMidia = { tentativaMs: 60, totalMs: 100, negociarSemMidiaMs: 30 };
  const entreis = () =>
    posts.filter((p) => p.tipo === "controle").map((p) => JSON.parse(p.payload ?? "{}") as { acao: string; resposta?: boolean });
  const ofertas = () => posts.filter((p) => p.tipo === "oferta");
  return { chamada, interno, posts, pedidos, local, entreis, ofertas, estado: () => estado };
}

const entreiRemoto = (s: string) => ({
  id: `sig-${s}`,
  tipo: "controle",
  payload: JSON.stringify({ acao: "entrei", s }),
  createdAt: new Date().toISOString(),
});

// ── 1) Médico: getUserMedia nunca responde; paciente já anunciou ──────────
{
  let liberarCamera: (s: StreamFalso) => void = () => {};
  const camera = new Promise<StreamFalso>((r) => (liberarCamera = r));
  const t = montar({ papel: "MEDICO", sinaisIniciais: [entreiRemoto("paciente-1")], getUserMedia: () => camera });
  const inicio = Date.now();
  t.chamada.iniciar();
  await dormir(15);
  igual("1a: antes do prazo, nada anunciado", t.entreis().length, 0);
  await dormir(60);
  // Depois de negociarSemMidiaMs: adotou o paciente, respondeu ao entrei e ofereceu (educado, mas é o único lado com remoto).
  igual("1b: anunciou a entrada sem mídia", t.entreis().some((e) => e.acao === "entrei"), true);
  igual("1c: respondeu ao entrei do paciente", t.entreis().some((e) => e.acao === "entrei" && e.resposta === true), true);
  igual("1d: criou UMA conexão", pcs.length, 1);
  const pc = pcs[0];
  igual("1e: transceivers recvonly (áudio e vídeo)", pc?.transceivers.map((x) => `${x.receiver.track.kind}:${x.direction}`), ["audio:recvonly", "video:recvonly"]);
  igual("1f: mandou a oferta", t.ofertas().length, 1);
  igual("1g: status conectando-p2p", t.estado().status, "conectando-p2p");
  await dormir(80);
  // Prazo de getUserMedia esgotado: aviso na tela, escada parou no 1º degrau.
  igual("1h: aviso de mídia indisponível", t.estado().erroMidia, AVISO_SEM_MIDIA);
  igual("1i: um único pedido de getUserMedia (escada parou)", t.pedidos.length, 1);
  igual("1j: prazo total respeitado (< 4 × tentativa)", Date.now() - inicio < 240, true);
  igual("1k: sem mic/cam ativos", [t.estado().micAtivo, t.estado().camAtivo], [false, false]);

  // Paciente responde à oferta.
  const sessao = t.interno.sessao as string;
  await (t.interno.processar as (s: unknown) => Promise<void>).call(t.chamada, {
    id: "resp-1",
    tipo: "resposta",
    payload: JSON.stringify({ s: "paciente-1", para: sessao, sdp: { type: "answer", sdp: "x" } }),
    createdAt: new Date().toISOString(),
  });
  igual("1l: resposta aplicada", pc.signalingState, "stable");

  // ── 2) A permissão foi aceita tarde: mídia entra na conexão existente ──
  const audio = new TrackFalsa("audio");
  const video = new TrackFalsa("video");
  liberarCamera(new StreamFalso([audio, video]));
  await dormir(30);
  igual("2a: streamLocal ligado", t.local.current?.getTracks().length, 2);
  igual("2b: replaceTrack com a track de áudio", pc.transceivers[0].trocas.map((x) => x?.id), [audio.id]);
  igual("2c: replaceTrack com a track de vídeo", pc.transceivers[1].trocas.map((x) => x?.id), [video.id]);
  igual("2d: transceivers passam a sendrecv", pc.transceivers.map((x) => x.direction), ["sendrecv", "sendrecv"]);
  igual("2e: setStreams no envio", pc.transceivers.map((x) => x.streamsDefinidos), [1, 1]);
  igual("2f: mesma conexão (sem recriar)", pcs.length, 1);
  igual("2g: renegociou (nova oferta)", t.ofertas().length, 2);
  igual("2h: aviso limpo e mídia ativa", [t.estado().erroMidia, t.estado().micAtivo, t.estado().camAtivo, t.estado().localPronto], [null, true, true, true]);
  t.chamada.destruir();
}

// ── 3) Paciente: getUserMedia nunca responde, médico ainda não apareceu ──
{
  const t = montar({ papel: "PACIENTE", sinaisIniciais: [], getUserMedia: () => new Promise(() => {}) });
  t.chamada.iniciar();
  await dormir(60);
  igual("3a: anunciou a entrada sem mídia", t.entreis().filter((e) => e.acao === "entrei" && !e.resposta).length, 1);
  igual("3b: sem conexão ainda (não conhece o médico)", pcs.length, 0);
  // Reanúncio de 6 s: força o relógio do último entrei e roda um ciclo.
  t.interno.ultimoEntrei = 0;
  await (t.interno.ciclo as () => Promise<void>).call(t.chamada);
  igual("3c: reanunciou o entrei", t.entreis().filter((e) => e.acao === "entrei" && !e.resposta).length, 2);
  // Médico aparece depois: conexão recvonly e espera a oferta (paciente é o mal-educado).
  await (t.interno.processar as (s: unknown) => Promise<void>).call(t.chamada, entreiRemoto("medico-1"));
  igual("3d: conexão criada recvonly", pcs[0]?.transceivers.map((x) => x.direction), ["recvonly", "recvonly"]);
  t.chamada.destruir();
}

// ── 4) Permissão negada (todas as tentativas recusam): segue sem mídia ──
{
  const negado = () => Promise.reject(Object.assign(new Error("negado"), { name: "NotAllowedError" }));
  const t = montar({ papel: "MEDICO", sinaisIniciais: [entreiRemoto("paciente-2")], getUserMedia: negado });
  t.chamada.iniciar();
  await dormir(30);
  igual("4a: tentou a escada inteira", t.pedidos.length, 4);
  igual("4b: aviso de mídia indisponível", t.estado().erroMidia, AVISO_SEM_MIDIA);
  igual("4c: anunciou e ofereceu", [t.entreis().length > 0, t.ofertas().length], [true, 1]);
  t.chamada.destruir();
}

// ── 5) Mídia tardia depois do fim da sala: tracks soltas ─────────────────
{
  let liberarCamera: (s: StreamFalso) => void = () => {};
  const camera = new Promise<StreamFalso>((r) => (liberarCamera = r));
  const t = montar({ papel: "PACIENTE", sinaisIniciais: [], getUserMedia: () => camera });
  t.chamada.iniciar();
  await dormir(90);
  t.chamada.destruir();
  const tardia = new TrackFalsa("video");
  liberarCamera(new StreamFalso([tardia]));
  await dormir(10);
  igual("5a: track tardia parada (câmera apagada)", tardia.readyState, "ended");
  igual("5b: streamLocal continua vazio", t.local.current, null);
}

// ── 6) esperarComPrazo ───────────────────────────────────────────────────
{
  igual("6a: ok", await esperarComPrazo(Promise.resolve(1), 50), { tipo: "ok", valor: 1 });
  igual("6b: prazo", (await esperarComPrazo(new Promise(() => {}), 5)).tipo, "prazo");
  igual("6c: erro", (await esperarComPrazo(Promise.reject(new Error("x")), 50)).tipo, "erro");
}

// ── 7) Dedup de controle no servidor (B9) ────────────────────────────────
{
  const antes = [JSON.stringify({ acao: "entrei", s: "a" }), JSON.stringify({ acao: "saiu", s: "a" })];
  igual("7a: entrei repetido NÃO é duplicado (reanúncio)", controleDuplicado(antes, "entrei", "a", "MEDICO"), false);
  igual("7b: saiu repetido na mesma sessão é duplicado", controleDuplicado(antes, "saiu", "a", "MEDICO"), true);
  igual("7c: saiu de outra sessão não é", controleDuplicado(antes, "saiu", "b", "MEDICO"), false);
  igual("7d: encerrada nova não é", controleDuplicado(antes, "encerrada", "a", "MEDICO"), false);
  igual("7e: encerrada gravada do paciente conta como saiu", controleDuplicado([JSON.stringify({ acao: "encerrada", s: "p" })], "saiu", "p", "PACIENTE"), true);
  igual("7f: payload inválido ignorado", controleDuplicado(["{"], "saiu", "a", "MEDICO"), false);
}

console.log(`teleconsulta-midia-travada: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
