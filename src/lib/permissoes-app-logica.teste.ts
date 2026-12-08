/** Rodar: bun src/lib/permissoes-app-logica.teste.ts */
import type { Item } from "./permissoes-app-logica";
import {
  acaoPrincipal,
  ajudaIndisponivel,
  ajudaNegada,
  chaveDispensaPermissoes,
  deNativo,
  deNavegador,
  deveMostrarCartao,
  dispensadoRecente,
  DISPENSA_PERMISSOES_MS,
  itensDoPapel,
  itensFaltando,
  estadoDeErroMidia,
  combinarEstadoMidia,
  mensagemDoPedido,
} from "./permissoes-app-logica";

let ok = 0, falhas = 0;
function igual(n: string, o: unknown, e: unknown) {
  if (JSON.stringify(o) === JSON.stringify(e)) ok++; else { falhas++; console.log(`FALHA ${n}: ${JSON.stringify(o)} ≠ ${JSON.stringify(e)}`); }
}
const agora = 1_800_000_000_000;

igual("paciente", itensDoPapel("PACIENTE"), ["camera", "microfone", "notificacoes"]);
igual("medico minúsculo", itensDoPapel("medico"), ["camera", "microfone", "notificacoes"]);
igual("admin só notificações", itensDoPapel("ADMIN"), ["notificacoes"]);
igual("sem papel", itensDoPapel(null), []);

igual("nativo granted", deNativo("granted"), "concedida");
igual("nativo denied", deNativo("denied"), "negada");
igual("nativo prompt", deNativo("prompt"), "pendente");
igual("nativo rationale", deNativo("prompt-with-rationale"), "pendente");
igual("nativo lixo", deNativo(undefined), "indisponivel");
igual("navegador default", deNavegador("default"), "pendente");
igual("navegador prompt", deNavegador("prompt"), "pendente");
igual("navegador granted", deNavegador("granted"), "concedida");

igual("dispensa vazia", dispensadoRecente(null, agora), false);
igual("dispensa recente", dispensadoRecente(String(agora - 1000), agora), true);
igual("dispensa velha", dispensadoRecente(String(agora - DISPENSA_PERMISSOES_MS - 1), agora), false);
igual("dispensa no futuro (relógio voltou)", dispensadoRecente(String(agora + 60_000), agora), false);
igual("chave por usuário", chaveDispensaPermissoes("u1"), "bion:permissoes-dispensado:u1");

const tudoPendente = { camera: "pendente", microfone: "pendente", notificacoes: "pendente" } as const;
const tudoOk = { camera: "concedida", microfone: "concedida", notificacoes: "concedida" } as const;
igual("faltando paciente", itensFaltando("PACIENTE", tudoPendente), ["camera", "microfone", "notificacoes"]);
igual("faltando admin ignora câmera", itensFaltando("ADMIN", { camera: "pendente", notificacoes: "concedida" }), []);
igual("indisponível não conta", itensFaltando("PACIENTE", { camera: "concedida", microfone: "concedida", notificacoes: "indisponivel" }), []);

igual("mostra quando pendente", deveMostrarCartao({ role: "PACIENTE", estado: tudoPendente, dispensadoEm: null, agora }), true);
igual("não mostra lendo", deveMostrarCartao({ role: "PACIENTE", estado: null, dispensadoEm: null, agora }), false);
igual("não mostra tudo ok", deveMostrarCartao({ role: "MEDICO", estado: tudoOk, dispensadoEm: null, agora }), false);
igual("não mostra dispensado", deveMostrarCartao({ role: "MEDICO", estado: tudoPendente, dispensadoEm: String(agora - 10), agora }), false);
igual("admin com notificação pendente", deveMostrarCartao({ role: "ADMIN", estado: { notificacoes: "pendente" }, dispensadoEm: null, agora }), true);
igual("mostra negada (orienta ajustes)", deveMostrarCartao({ role: "PACIENTE", estado: { ...tudoOk, camera: "negada" }, dispensadoEm: null, agora }), true);

igual("ação pedir", acaoPrincipal("PACIENTE", { ...tudoOk, microfone: "pendente", camera: "negada" }), "pedir");
igual("ação ajustes", acaoPrincipal("PACIENTE", { ...tudoOk, camera: "negada" }), "ajustes");
igual("ação nenhuma", acaoPrincipal("PACIENTE", tudoOk), null);

igual("ajuda android", ajudaNegada("app_android").includes("Configurações"), true);
igual("ajuda ios", ajudaNegada("app_ios").includes("Ajustes"), true);
igual("ajuda web", ajudaNegada("web").includes("cadeado"), true);
igual("indisponível app", ajudaIndisponivel("app_android", "notificacoes")?.includes("Atualize"), true);
igual("indisponível web", ajudaIndisponivel("web", "notificacoes"), null);

igual("erro NotAllowed", estadoDeErroMidia("NotAllowedError"), "negada");
igual("erro NotFound", estadoDeErroMidia("NotFoundError"), "indisponivel");
igual("erro NotReadable", estadoDeErroMidia("NotReadableError"), "erro");
igual("erro desconhecido", estadoDeErroMidia(undefined), "erro");

igual("query prompt, sem pista", combinarEstadoMidia({ consulta: "pendente", temRotulos: false, lembradoOk: false }), "pendente");
igual("query prompt, rótulos (WebView já liberada)", combinarEstadoMidia({ consulta: "pendente", temRotulos: true, lembradoOk: false }), "concedida");
igual("query prompt, lembrado ok", combinarEstadoMidia({ consulta: "pendente", temRotulos: false, lembradoOk: true }), "concedida");
igual("query granted", combinarEstadoMidia({ consulta: "concedida", temRotulos: false, lembradoOk: false }), "concedida");
igual("query denied sem pista", combinarEstadoMidia({ consulta: "negada", temRotulos: false, lembradoOk: false }), "negada");
igual("sem aparelho", combinarEstadoMidia({ consulta: "indisponivel", temRotulos: true, lembradoOk: true }), "indisponivel");

const base = { ambiente: "app_android" as const, temPlugin: false, itens: ["camera", "microfone", "notificacoes"] as Item[] };
igual("msg: app antigo, cam+mic ok", mensagemDoPedido({ ...base, estado: { camera: "concedida", microfone: "concedida", notificacoes: "indisponivel" } }).texto.includes("atualize o app"), true);
igual("msg: negada → erro + ajustes", mensagemDoPedido({ ...base, estado: { camera: "negada", microfone: "concedida", notificacoes: "indisponivel" } }).tipo, "erro");
igual("msg: negada cita ajustes", mensagemDoPedido({ ...base, estado: { camera: "negada", microfone: "negada", notificacoes: "indisponivel" } }).texto.includes("Configurações"), true);
igual("msg: erro nativo", mensagemDoPedido({ ...base, temPlugin: true, estado: { camera: "pendente" }, erroNativo: "x" }).tipo, "erro");
igual("msg: erro de mídia", mensagemDoPedido({ ...base, estado: { camera: "pendente", microfone: "pendente" }, erroMidia: true }).tipo, "erro");
igual("msg: sem câmera", mensagemDoPedido({ ...base, estado: { camera: "indisponivel", microfone: "concedida", notificacoes: "concedida" } }).tipo, "aviso");
igual("msg: pendente nunca vira ok", mensagemDoPedido({ ...base, estado: { camera: "pendente", microfone: "pendente", notificacoes: "pendente" } }).tipo, "aviso");
igual("msg: tudo ok", mensagemDoPedido({ ...base, temPlugin: true, estado: { camera: "concedida", microfone: "concedida", notificacoes: "concedida" } }), { tipo: "ok", texto: "Tudo liberado." });
igual("msg: admin só notificações ok", mensagemDoPedido({ ambiente: "web", temPlugin: false, itens: ["notificacoes"], estado: { notificacoes: "concedida" } }).tipo, "ok");

console.log(`permissoes-app-logica: ${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);
