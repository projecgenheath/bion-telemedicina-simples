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

/* ------------------------------------------------------------------ */
/* Leitura confiável e mensagens (nada falha em silêncio)               */
/* ------------------------------------------------------------------ */

/** Resultado de um getUserMedia: nome do erro (DOMException.name) → o que isso significa. */
export function estadoDeErroMidia(nome: string | undefined): Estado | "erro" {
  switch (nome) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "negada";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "indisponivel";
    default:
      return "erro"; // NotReadableError (outro app usando), AbortError, desconhecido
  }
}

/**
 * Câmera/microfone na WebView: `permissions.query` quase sempre devolve "prompt",
 * mesmo com a permissão do Android já dada (era o bug do "clico e nada acontece").
 * Por isso combinamos: query concedida/negada de verdade > rótulos de dispositivo
 * visíveis (só aparecem com permissão) > sucesso lembrado de um getUserMedia anterior.
 */
export function combinarEstadoMidia(o: { consulta: Estado; temRotulos: boolean; lembradoOk: boolean }): Estado {
  // Resposta firme da Permissions API (concedida/negada/sem aparelho) vale; só "pendente" é duvidoso.
  if (o.consulta !== "pendente") return o.consulta;
  return o.temRotulos || o.lembradoOk ? "concedida" : "pendente";
}

export type Mensagem = { tipo: "ok" | "aviso" | "erro"; texto: string };

/** Mensagem depois do clique em "Permitir acesso". Sempre devolve algo. */
export function mensagemDoPedido(o: {
  ambiente: Ambiente;
  temPlugin: boolean;
  itens: Item[];
  estado: EstadoPermissoes;
  erroNativo?: string | null;
  erroMidia?: boolean;
  semChavePush?: boolean;
}): Mensagem {
  const nome = (i: Item) => ROTULO_ITEM[i].toLowerCase();
  const lista = (is: Item[]) => is.map(nome).join(", ").replace(/, ([^,]*)$/, " e $1");
  const negadas = o.itens.filter((i) => o.estado[i] === "negada");
  if (negadas.length) {
    return { tipo: "erro", texto: `Bloqueado: ${lista(negadas)}. O sistema não pergunta de novo. ${ajudaNegada(o.ambiente)}` };
  }
  if (o.erroNativo) {
    return { tipo: "erro", texto: `Não foi possível pedir a permissão (${o.erroNativo}). Feche e abra o app e tente de novo.` };
  }
  if (o.erroMidia) {
    return { tipo: "erro", texto: "Não foi possível acessar a câmera ou o microfone agora. Feche outros apps que usam a câmera e tente de novo." };
  }
  const semAparelho = (["camera", "microfone"] as Item[]).filter((i) => o.itens.includes(i) && o.estado[i] === "indisponivel");
  if (semAparelho.length) {
    return { tipo: "aviso", texto: `Este aparelho não tem ${lista(semAparelho)} disponível.` };
  }
  const pendentes = o.itens.filter((i) => o.estado[i] === "pendente");
  if (pendentes.length) {
    return { tipo: "aviso", texto: `Ainda falta liberar ${lista(pendentes)}. Toque em "Permitir acesso" e escolha "Permitir" na janela do sistema.` };
  }
  const notifIndisp = o.itens.includes("notificacoes") && o.estado.notificacoes === "indisponivel";
  if (notifIndisp) {
    if ((o.ambiente === "app_android" || o.ambiente === "app_ios") && !o.temPlugin) {
      return { tipo: "aviso", texto: "Câmera e microfone liberados. Para receber o aviso da consulta, atualize o app BION." };
    }
    if (o.semChavePush) return { tipo: "aviso", texto: "Câmera e microfone liberados. As notificações ainda não estão disponíveis neste momento." };
    return { tipo: "aviso", texto: "Liberado, mas este navegador não permite notificações." };
  }
  return { tipo: "ok", texto: "Tudo liberado." };
}
