/** Rodar: bun src/lib/permissoes-app.teste.ts — simula a WebView do Android (sem navegador). */
import { mensagemDoPedido } from "./permissoes-app-logica";

let ok = 0, falhas = 0;
function igual(n: string, o: unknown, e: unknown) {
  if (JSON.stringify(o) === JSON.stringify(e)) ok++; else { falhas++; console.log(`FALHA ${n}: ${JSON.stringify(o)} ≠ ${JSON.stringify(e)}`); }
}

const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
function montar(o: { plugin?: Record<string, unknown>; gum: "ok" | "negado" | "semcamera" | "ocupado"; query?: string; rotulos?: boolean }) {
  store.clear();
  const nav = {
    userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile",
    maxTouchPoints: 5,
    permissions: { query: async () => ({ state: o.query ?? "prompt" }) },
    mediaDevices: {
      getUserMedia: async () => {
        if (o.gum === "ok") return { getTracks: () => [{ stop() {} }] };
        const nome = { negado: "NotAllowedError", semcamera: "NotFoundError", ocupado: "NotReadableError" }[o.gum];
        throw Object.assign(new Error("x"), { name: nome });
      },
      enumerateDevices: async () => (o.rotulos ? [{ kind: "videoinput", label: "cam" }, { kind: "audioinput", label: "mic" }] : [{ kind: "videoinput", label: "" }]),
    },
  };
  g.navigator = nav;
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  g.window = { isSecureContext: true, matchMedia: () => ({ matches: false }), Capacitor: { isNativePlatform: () => true, getPlatform: () => "android", Plugins: o.plugin ?? {} } };
  g.Notification = undefined;
}
const mod = await import("./permissoes-app");
const itens = ["camera", "microfone", "notificacoes"] as const;

// 1) APK 1.3 (sem plugin), permissão do Android JÁ concedida: a Permissions API diz "prompt".
montar({ gum: "ok" });
igual("plugin ausente", mod.pluginNativo(), null);
igual("antes do clique: pendente (query mente)", (await mod.lerPermissoes([...itens])).camera, "pendente");
let r = await mod.pedirPermissoes([...itens], { chaveVapid: null });
igual("depois do clique: câmera concedida", r.estado.camera, "concedida");
igual("depois do clique: microfone concedido", r.estado.microfone, "concedida");
igual("notificações indisponíveis no app antigo", r.estado.notificacoes, "indisponivel");
const m = mensagemDoPedido({ ambiente: mod.ambienteAtual(), temPlugin: r.temPlugin, itens: [...itens], estado: r.estado });
igual("mensagem pede atualizar o app", m.texto.includes("atualize o app BION"), true);
igual("relê como concedida (sucesso lembrado)", (await mod.lerPermissoes([...itens])).camera, "concedida");

// 2) 1.3, permissão negada de vez.
montar({ gum: "negado" });
r = await mod.pedirPermissoes([...itens], { chaveVapid: null });
igual("negado: câmera negada", r.estado.camera, "negada");
igual("negado: mensagem de erro com ajustes", mensagemDoPedido({ ambiente: "app_android", temPlugin: false, itens: [...itens], estado: r.estado }).texto.includes("Configurações"), true);

// 3) Sem câmera / câmera ocupada: nunca silencioso.
montar({ gum: "semcamera" });
r = await mod.pedirPermissoes([...itens], { chaveVapid: null });
igual("sem câmera: indisponível", r.estado.camera, "indisponivel");
montar({ gum: "ocupado" });
r = await mod.pedirPermissoes([...itens], { chaveVapid: null });
igual("ocupada: erroMidia", r.erroMidia, true);
igual("ocupada: mensagem de erro", mensagemDoPedido({ ambiente: "app_android", temPlugin: false, itens: [...itens], estado: r.estado, erroMidia: r.erroMidia }).tipo, "erro");

// 4) Rótulos visíveis (permissão já dada nesta sessão) → concedida sem clicar.
montar({ gum: "ok", rotulos: true });
igual("rótulos → concedida", (await mod.lerPermissoes(["camera", "microfone"])).camera, "concedida");

// 5) APK 1.4: o plugin vem em Capacitor.Plugins (SEM registerPlugin — página remota).
const chamadas: string[] = [];
let estadoNativo = { camera: "prompt", microphone: "prompt", notifications: "prompt" };
montar({
  gum: "ok",
  plugin: {
    BionPermissoes: {
      estado: async () => estadoNativo,
      pedir: async (o: { permissions: string[] }) => { chamadas.push(o.permissions.join(",")); estadoNativo = { camera: "granted", microphone: "granted", notifications: "granted" }; return estadoNativo; },
      abrirAjustes: async () => { chamadas.push("ajustes"); },
      notificar: async () => undefined,
    },
  },
});
igual("plugin encontrado em Capacitor.Plugins", mod.pluginNativo() !== null, true);
igual("estado nativo pendente", (await mod.lerPermissoes([...itens])).notificacoes, "pendente");
r = await mod.pedirPermissoes([...itens], { chaveVapid: null });
igual("plugin.pedir recebeu os 3", chamadas[0], "camera,microphone,notifications");
igual("1.4: tudo concedido", [r.estado.camera, r.estado.microfone, r.estado.notificacoes], ["concedida", "concedida", "concedida"]);
igual("1.4: mensagem ok", mensagemDoPedido({ ambiente: "app_android", temPlugin: true, itens: [...itens], estado: r.estado }).tipo, "ok");
igual("abrirAjustes via plugin", await mod.abrirAjustesApp(), true);

// 6) 1.4 com plugin que falha: erro vira mensagem, não silêncio.
montar({ gum: "ok", plugin: { BionPermissoes: { estado: async () => ({ camera: "prompt", microphone: "prompt", notifications: "prompt" }), pedir: async () => { throw new Error("boom"); }, abrirAjustes: async () => undefined, notificar: async () => undefined } } });
r = await mod.pedirPermissoes([...itens], { chaveVapid: null });
igual("plugin falhou: erroNativo preenchido", r.erroNativo, "boom");

// 7) Navegador comum: sem plugin, sem Capacitor.
montar({ gum: "ok" });
(g.window as Record<string, unknown>).Capacitor = undefined;
igual("web: ambiente", mod.ambienteAtual(), "web");
igual("web: sem plugin", mod.pluginNativo(), null);
igual("web: abrirAjustes false", await mod.abrirAjustesApp(), false);

console.log(`permissoes-app: ${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);
