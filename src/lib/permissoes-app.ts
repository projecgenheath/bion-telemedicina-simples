"use client";
import { ativarPush, chavePublica, permissaoAtual, suportePush } from "@/lib/push-cliente";
import { deNativo, deNavegador, type Ambiente, type Estado, type EstadoPermissoes, type Item } from "@/lib/permissoes-app-logica";

/**
 * Permissões do aparelho para os três perfis (ver permissoes-app-logica.ts).
 *
 * App nativo (Capacitor): a página remota recebe `window.Capacitor` (ponte
 * injetada pelo app). O plugin nativo `BionPermissoes` (Android:
 * BionPermissoesPlugin.java) lê/pede CAMERA, RECORD_AUDIO e POST_NOTIFICATIONS
 * e mostra a notificação local do toque. Sem o plugin (APK antigo), câmera e
 * microfone ainda são pedidos pelo getUserMedia (a WebView do Capacitor
 * repassa o pedido ao Android), mas notificações ficam indisponíveis.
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
  isPluginAvailable?: (nome: string) => boolean;
  registerPlugin?: <T>(nome: string) => T;
};

const NOME_PLUGIN = "BionPermissoes";
let pluginCache: PluginPermissoes | null | undefined;

function capacitor(): CapacitorGlobal | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor) ?? null;
}

export function ambienteAtual(): Ambiente {
  const cap = capacitor();
  if (!cap?.isNativePlatform?.()) return "web";
  return cap.getPlatform?.() === "ios" ? "app_ios" : "app_android";
}

export function pluginNativo(): PluginPermissoes | null {
  if (pluginCache !== undefined) return pluginCache;
  const cap = capacitor();
  pluginCache =
    cap?.isNativePlatform?.() && cap.isPluginAvailable?.(NOME_PLUGIN) && cap.registerPlugin
      ? cap.registerPlugin<PluginPermissoes>(NOME_PLUGIN)
      : null;
  return pluginCache;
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

async function consultarNavegador(nome: "camera" | "microphone"): Promise<Estado> {
  try {
    if (!("permissions" in navigator) || typeof navigator.permissions.query !== "function") return temGetUserMedia() ? "pendente" : "indisponivel";
    const s = await navigator.permissions.query({ name: nome as PermissionName });
    return deNavegador(s.state);
  } catch {
    // Firefox/WebView antiga não conhecem "camera"/"microphone": tratar como "ainda não perguntado".
    return temGetUserMedia() ? "pendente" : "indisponivel";
  }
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

/** Abre câmera/microfone só para disparar o pedido do sistema e solta na hora. */
async function pedirMidia(itens: Item[]): Promise<void> {
  const video = itens.includes("camera");
  const audio = itens.includes("microfone");
  if ((!video && !audio) || !temGetUserMedia()) return;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video, audio });
    s.getTracks().forEach((t) => t.stop());
  } catch {
    // Negado ou sem câmera: o estado relido depois do pedido mostra o que faltou.
  }
}

/**
 * Pede o que estiver pendente. SÓ a partir de um clique (Safari e Chrome exigem gesto).
 * `chaveVapid` deve vir do mount (o Safari perde o gesto se buscar no clique).
 */
export async function pedirPermissoes(
  itens: Item[],
  o: { usuarioId?: string; chaveVapid: string | null },
): Promise<EstadoPermissoes> {
  const plugin = pluginNativo();
  if (plugin) {
    try {
      await plugin.pedir({ permissions: itens.map((i) => ALIAS[i]) });
    } catch {
      /* segue: getUserMedia abaixo ainda pede câmera/microfone pela WebView */
    }
    await pedirMidia(itens);
    return lerPermissoes(itens);
  }
  // Web: notificação PRIMEIRO (é o pedido mais sensível ao gesto no Safari).
  if (itens.includes("notificacoes") && ambienteAtual() === "web" && notificacoesWeb() === "pendente" && o.chaveVapid) {
    await ativarPush(o.usuarioId, o.chaveVapid);
  }
  await pedirMidia(itens);
  return lerPermissoes(itens);
}

export async function abrirAjustesApp(): Promise<boolean> {
  const plugin = pluginNativo();
  if (!plugin) return false;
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
