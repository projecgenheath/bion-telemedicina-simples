/**
 * Permissões do aparelho (câmera, microfone, notificações) — lógica pura,
 * testável sem navegador. Vale para os três perfis:
 *  - PACIENTE e MEDICO: câmera + microfone (videochamada) + notificações (toque da consulta);
 *  - ADMIN: só notificações (não entra em videochamada).
 *
 * Onde roda:
 *  - "app_android" / "app_ios": app Capacitor (WebView). A WebView NÃO tem Web Push
 *    nem a API Notification; as notificações dependem do plugin nativo
 *    BionPermissoes (android/.../BionPermissoesPlugin.java). APK antigo, sem o
 *    plugin, mostra notificações como "indisponível" e orienta atualizar o app.
 *  - "web": navegador (Chrome, Safari, PWA). Notificações = Web Push.
 */
export type Item = "camera" | "microfone" | "notificacoes";
export type Estado = "concedida" | "negada" | "pendente" | "indisponivel";
export type Ambiente = "app_android" | "app_ios" | "web";
export type EstadoPermissoes = Partial<Record<Item, Estado>>;

export const DISPENSA_PERMISSOES_PREFIXO = "bion:permissoes-dispensado";
/** "Agora não" esconde o cartão por 3 dias (por usuário: aparelho compartilhado). */
export const DISPENSA_PERMISSOES_MS = 3 * 24 * 60 * 60 * 1000;
export const chaveDispensaPermissoes = (usuarioId?: string) =>
  usuarioId ? `${DISPENSA_PERMISSOES_PREFIXO}:${usuarioId}` : DISPENSA_PERMISSOES_PREFIXO;

export const ROTULO_ITEM: Record<Item, string> = {
  camera: "Câmera",
  microfone: "Microfone",
  notificacoes: "Notificações",
};

export function itensDoPapel(role: string | null | undefined): Item[] {
  const r = (role ?? "").toUpperCase();
  if (r === "PACIENTE" || r === "MEDICO") return ["camera", "microfone", "notificacoes"];
  if (r === "ADMIN") return ["notificacoes"];
  return [];
}

/** Estado nativo (Capacitor: granted/denied/prompt/prompt-with-rationale) → Estado. */
export function deNativo(v: unknown): Estado {
  if (v === "granted") return "concedida";
  if (v === "denied") return "negada";
  if (v === "prompt" || v === "prompt-with-rationale") return "pendente";
  return "indisponivel";
}

/** Permissions API do navegador / Notification.permission → Estado. */
export function deNavegador(v: unknown): Estado {
  if (v === "granted") return "concedida";
  if (v === "denied") return "negada";
  if (v === "prompt" || v === "default") return "pendente";
  return "indisponivel";
}

export function dispensadoRecente(valor: string | null, agora: number): boolean {
  const t = Number(valor);
  return Number.isFinite(t) && t > 0 && agora - t < DISPENSA_PERMISSOES_MS && t <= agora;
}

/** Itens do papel que ainda dá para pedir (pendente) ou que o usuário precisa liberar nos ajustes (negada). */
export function itensFaltando(role: string | null | undefined, estado: EstadoPermissoes): Item[] {
  return itensDoPapel(role).filter((i) => estado[i] === "pendente" || estado[i] === "negada");
}

export function deveMostrarCartao(o: {
  role: string | null | undefined;
  estado: EstadoPermissoes | null;
  dispensadoEm: string | null;
  agora: number;
}): boolean {
  if (!o.estado) return false; // ainda lendo
  if (dispensadoRecente(o.dispensadoEm, o.agora)) return false;
  return itensFaltando(o.role, o.estado).length > 0;
}

/** O que o botão principal faz: pedir (há pendentes) ou abrir os ajustes (só negadas). */
export function acaoPrincipal(role: string | null | undefined, estado: EstadoPermissoes): "pedir" | "ajustes" | null {
  const faltando = itensFaltando(role, estado);
  if (faltando.length === 0) return null;
  return faltando.some((i) => estado[i] === "pendente") ? "pedir" : "ajustes";
}

/** Texto de ajuda quando alguma permissão foi negada (o sistema não pergunta de novo). */
export function ajudaNegada(ambiente: Ambiente): string {
  if (ambiente === "app_android") return "Abra Configurações › Apps › BION › Permissões e libere o que está bloqueado.";
  if (ambiente === "app_ios") return "Abra Ajustes › BION e libere o que está bloqueado.";
  return "Toque no cadeado ao lado do endereço do site e libere o que está bloqueado.";
}

/** No app nativo sem o plugin (APK antigo), notificações ficam indisponíveis até atualizar. */
export function ajudaIndisponivel(ambiente: Ambiente, item: Item): string | null {
  if (item !== "notificacoes") return null;
  if (ambiente === "app_android" || ambiente === "app_ios") return "Atualize o app BION para receber notificações.";
  return null;
}
