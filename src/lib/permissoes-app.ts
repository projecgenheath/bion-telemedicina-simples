"use client";
import { ativarPush, chavePublica, permissaoAtual, suportePush } from "@/lib/push-cliente";
import {
  combinarEstadoMidia,
  deNativo,
  deNavegador,
  estadoDeErroMidia,
  type Ambiente,
  type Estado,
  type EstadoPermissoes,
  type Item,
} from "@/lib/permissoes-app-logica";

/**
 * Permissões do aparelho para os três perfis (ver permissoes-app-logica.ts).
 *
 * App nativo (Capacitor): a página remota recebe `window.Capacitor` (ponte
 * injetada pelo app). O plugin nativo `BionPermissoes` (Android:
 * BionPermissoesPlugin.java) lê/pede CAMERA, RECORD_AUDIO e POST_NOTIFICATIONS
 * e mostra a notificação local do toque. Sem o plugin (APK antigo), câmera e
 * microfone ainda são pedidos pelo getUserMedia (a WebView do Capacitor
 * repassa o pedido ao Android), mas notificações ficam indisponíveis.
 *
 * ATENÇÃO (página remota): o app carrega o site por server.url, então NÃO existe o
 * runtime do @capacitor/core na página — `Capacitor.registerPlugin` é undefined.
 * O Android injeta `Capacitor.Plugins.<Nome>` com os métodos do plugin; é isso que
 * usamos. (A 1.4 original usava registerPlugin e nunca achava o plugin.)
 */

type EstadoNativo = { camera?: string; microphone?: string; notifications?: string };
type PluginPermissoes = {
  estado(): Promise<EstadoNativo>;
  pedir(o: { permissions: string[] }): Promise<EstadoNativo>;
  abrirAjustes(): Promise<void>;
  notificar(o: { id: number; titulo: string; corpo: string; url?: string }): Promise<void>;
};
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
};

const NOME_PLUGIN = "BionPermissoes";

function capacitor(): CapacitorGlobal | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor) ?? null;
}

export function ambienteAtual(): Ambiente {
  const cap = capacitor();
  if (!cap?.isNativePlatform?.()) return "web";
  return cap.getPlatform?.() === "ios" ? "app_ios" : "app_android";
}

/** O plugin injetado pelo Android (APK 1.4+). null = app antigo ou navegador. */
export function pluginNativo(): PluginPermissoes | null {
  const cap = capacitor();
  if (!cap?.isNativePlatform?.()) return null;
  const p = cap.Plugins?.[NOME_PLUGIN] as Partial<PluginPermissoes> | undefined;
  return p && typeof p.estado === "function" && typeof p.pedir === "function" ? (p as PluginPermissoes) : null;
}

const ALIAS: Record<Item, keyof EstadoNativo> = { camera: "camera", microfone: "microphone", notificacoes: "notifications" };

function deEstadoNativo(e: EstadoNativo, itens: Item[]): EstadoPermissoes {
  const r: EstadoPermissoes = {};
  for (const i of itens) r[i] = deNativo(e[ALIAS[i]]);
  return r;
}

function temGetUserMedia(): boolean {
  return typeof navigator !== "undefined" && "mediaDevices" in navigator && typeof navigator.mediaDevices?.getUserMedia === "function";
}

/* Sucesso lembrado: a Permissions API da WebView diz "prompt" mesmo com a permissão dada. */
const chaveOk = (i: "camera" | "microfone") => `bion:midia-ok:${i}`;
function lembrar(i: "camera" | "microfone", ok: boolean) {
  try {
    if (ok) localStorage.setItem(chaveOk(i), String(Date.now()));
    else localStorage.removeItem(chaveOk(i));
  } catch {}
}
function lembradoOk(i: "camera" | "microfone"): boolean {
  try {
    return !!localStorage.getItem(chaveOk(i));
  } catch {
    return false;
  }
}

/** Rótulos de dispositivo só aparecem quando há permissão (sem abrir câmera nem pedir nada). */
async function temRotulos(tipo: "videoinput" | "audioinput"): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return false;
    const ds = await navigator.mediaDevices.enumerateDevices();
    return ds.some((d) => d.kind === tipo && !!d.label);
  } catch {
    return false;
  }
}

async function consultarNavegador(nome: "camera" | "microphone"): Promise<Estado> {
  const item = nome === "camera" ? "camera" : "microfone";
  let consulta: Estado;
  try {
    if (!("permissions" in navigator) || typeof navigator.permissions.query !== "function") {
      consulta = temGetUserMedia() ? "pendente" : "indisponivel";
    } else {
      consulta = deNavegador((await navigator.permissions.query({ name: nome as PermissionName })).state);
    }
  } catch {
    // Firefox/WebView antiga não conhecem "camera"/"microphone": tratar como "ainda não perguntado".
    consulta = temGetUserMedia() ? "pendente" : "indisponivel";
  }
  return combinarEstadoMidia({
    consulta,
    temRotulos: await temRotulos(nome === "camera" ? "videoinput" : "audioinput"),
    lembradoOk: lembradoOk(item),
  });
}

function notificacoesWeb(): Estado {
  const sup = suportePush();
  if (!sup.ok) return "indisponivel";
  return deNavegador(permissaoAtual());
}

/** Lê o estado atual sem pedir nada. */
export async function lerPermissoes(itens: Item[]): Promise<EstadoPermissoes> {
  const plugin = pluginNativo();
  if (plugin) {
    try {
      return deEstadoNativo(await plugin.estado(), itens);
    } catch {
      /* cai no caminho web */
    }
  }
  const nativo = ambienteAtual() !== "web";
  const r: EstadoPermissoes = {};
  for (const i of itens) {
    if (i === "camera") r[i] = await consultarNavegador("camera");
    else if (i === "microfone") r[i] = await consultarNavegador("microphone");
    else r[i] = nativo ? "indisponivel" : notificacoesWeb();
  }
  return r;
}

type ResultadoMidia = { camera?: Estado; microfone?: Estado; erro: boolean };

/** Uma tentativa de getUserMedia; solta as trilhas na hora. */
async function tentarMidia(video: boolean, audio: boolean): Promise<{ ok: true } | { ok: false; nome?: string }> {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video, audio });
    s.getTracks().forEach((t) => t.stop());
    return { ok: true };
  } catch (e) {
    return { ok: false, nome: (e as { name?: string } | null)?.name };
  }
}

/**
 * Pede câmera/microfone pelo getUserMedia (dispara o pedido do Android na WebView) e
 * devolve o resultado REAL de cada um — não depende da Permissions API.
 * Se o pedido junto falhar, tenta um de cada vez para saber qual foi bloqueado.
 */
async function pedirMidia(itens: Item[]): Promise<ResultadoMidia> {
  const video = itens.includes("camera");
  const audio = itens.includes("microfone");
  const r: ResultadoMidia = { erro: false };
  if (!video && !audio) return r;
  if (!temGetUserMedia()) {
    if (video) r.camera = "indisponivel";
    if (audio) r.microfone = "indisponivel";
    r.erro = true;
    return r;
  }
  const junto = await tentarMidia(video, audio);
  if (junto.ok) {
    if (video) { r.camera = "concedida"; lembrar("camera", true); }
    if (audio) { r.microfone = "concedida"; lembrar("microfone", true); }
    return r;
  }
  const partes: ["camera" | "microfone", boolean, boolean][] = [];
  if (video) partes.push(["camera", true, false]);
  if (audio) partes.push(["microfone", false, true]);
  for (const [item, v, a] of partes) {
    const um = partes.length === 1 ? junto : await tentarMidia(v, a);
    if (um.ok) { r[item] = "concedida"; lembrar(item, true); continue; }
    lembrar(item, false);
    const e = estadoDeErroMidia(um.nome);
    if (e === "erro") { r.erro = true; r[item] = "pendente"; } else r[item] = e;
  }
  return r;
}

export type ResultadoPedido = {
  estado: EstadoPermissoes;
  temPlugin: boolean;
  erroNativo: string | null;
  erroMidia: boolean;
  semChavePush: boolean;
};

/**
 * Pede o que estiver pendente. SÓ a partir de um clique (Safari e Chrome exigem gesto).
 * `chaveVapid` deve vir do mount (o Safari perde o gesto se buscar no clique).
 * Nunca falha em silêncio: devolve o resultado de cada passo para a tela explicar.
 */
export async function pedirPermissoes(
  itens: Item[],
  o: { usuarioId?: string; chaveVapid: string | null },
): Promise<ResultadoPedido> {
  const plugin = pluginNativo();
  let erroNativo: string | null = null;
  let semChavePush = false;
  if (plugin) {
    try {
      await plugin.pedir({ permissions: itens.map((i) => ALIAS[i]) });
    } catch (e) {
      erroNativo = (e as { message?: string } | null)?.message?.slice(0, 80) || "erro desconhecido";
    }
    const midia = await pedirMidia(itens); // getUserMedia: o 1º pedido da WebView, e confirma o resultado
    const estado = await lerPermissoes(itens);
    // O plugin é a fonte oficial; se ele diz "pendente" mas o getUserMedia funcionou, vale o getUserMedia.
    for (const i of ["camera", "microfone"] as const) if (midia[i] === "concedida" && estado[i] === "pendente") estado[i] = "concedida";
    if (midia.camera === "negada") estado.camera = "negada";
    if (midia.microfone === "negada") estado.microfone = "negada";
    return { estado, temPlugin: true, erroNativo, erroMidia: midia.erro, semChavePush };
  }
  // Web / app antigo: notificação PRIMEIRO no navegador (pedido mais sensível ao gesto no Safari).
  if (itens.includes("notificacoes") && ambienteAtual() === "web" && notificacoesWeb() === "pendente") {
    if (o.chaveVapid) await ativarPush(o.usuarioId, o.chaveVapid);
    else semChavePush = true;
  }
  const midia = await pedirMidia(itens);
  const estado = await lerPermissoes(itens);
  if (midia.camera) estado.camera = midia.camera === "pendente" ? estado.camera : midia.camera;
  if (midia.microfone) estado.microfone = midia.microfone === "pendente" ? estado.microfone : midia.microfone;
  return { estado, temPlugin: false, erroNativo: null, erroMidia: midia.erro, semChavePush };
}

export async function abrirAjustesApp(): Promise<boolean> {
  const plugin = pluginNativo();
  if (!plugin || typeof plugin.abrirAjustes !== "function") return false;
  try {
    await plugin.abrirAjustes();
    return true;
  } catch {
    return false;
  }
}

export { chavePublica };

/** Id numérico estável por consulta (a notificação do mesmo toque substitui a anterior). */
export function idNotificacao(consultaId: string): number {
  let h = 0;
  for (let i = 0; i < consultaId.length; i++) h = (h * 31 + consultaId.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}

/**
 * Toque da consulta com o app nativo em segundo plano: a WebView não tem Web
 * Push, então o evento Realtime vira notificação local do Android (texto
 * genérico, sem nome nem especialidade — mesma decisão do push).
 * Com o app fechado ninguém recebe o evento: isso exige FCM (passo de produção).
 */
export function avisarToqueNativo(consultaId: string): void {
  const plugin = pluginNativo();
  if (!plugin || typeof document === "undefined" || document.visibilityState !== "hidden") return;
  void plugin
    .notificar({
      id: idNotificacao(consultaId),
      titulo: "Sua consulta vai começar",
      corpo: "Toque para entrar na sala.",
      url: `/consulta?consulta=${encodeURIComponent(consultaId)}`,
    })
    .catch(() => undefined);
}
