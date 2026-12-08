"use client";
import { useEffect, useState } from "react";
import { BellRing, Camera, Check, Mic, ShieldCheck, X } from "lucide-react";
import {
  acaoPrincipal,
  ajudaIndisponivel,
  ajudaNegada,
  chaveDispensaPermissoes,
  deveMostrarCartao,
  itensDoPapel,
  mensagemDoPedido,
  ROTULO_ITEM,
  type Ambiente,
  type Mensagem,
  type EstadoPermissoes,
  type Item,
} from "@/lib/permissoes-app-logica";
import { abrirAjustesApp, ambienteAtual, chavePublica, lerPermissoes, pedirPermissoes, pluginNativo } from "@/lib/permissoes-app";
import { sincronizarPush, suportePush } from "@/lib/push-cliente";

/**
 * Cartão "Permissões do app" — PACIENTE, MEDICO e ADMIN (substitui o antigo
 * AvisoAtivarToque, que só aparecia no navegador para paciente/médico e
 * nunca no app nativo). Montado em:
 *  - paciente/PacienteApp.tsx (avisos da home),
 *  - medico/telas/TelaInicio.tsx (coluna central),
 *  - admin/TorreAdmin.tsx (Centro de Comando; admin só vê notificações).
 * Pede câmera + microfone + notificações num clique; se algo foi negado, orienta
 * a liberar nos ajustes (o sistema não pergunta de novo).
 */
const ICONE: Record<Item, typeof Camera> = { camera: Camera, microfone: Mic, notificacoes: BellRing };

export function PermissoesApp({ role, usuarioId, className = "" }: { role: string | null | undefined; usuarioId?: string; className?: string }) {
  const [estado, setEstado] = useState<EstadoPermissoes | null>(null);
  const [ambiente, setAmbiente] = useState<Ambiente>("web");
  const [chave, setChave] = useState<string | null>(null);
  const [dispensadoEm, setDispensadoEm] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem | null>(null);
  const itens = itensDoPapel(role);
  const chaveItens = itens.join(",");

  useEffect(() => {
    let vivo = true;
    const lista = chaveItens ? (chaveItens.split(",") as Item[]) : [];
    if (lista.length === 0) return;
    setAmbiente(ambienteAtual());
    try {
      setDispensadoEm(localStorage.getItem(chaveDispensaPermissoes(usuarioId)));
    } catch {}
    // Notificação já liberada no navegador: mantém a inscrição do push em dia.
    void sincronizarPush(usuarioId);
    void chavePublica().then((c) => vivo && setChave(c));
    const reler = () => void lerPermissoes(lista).then((e) => vivo && setEstado(e));
    reler();
    // Voltou dos ajustes do sistema: relê.
    const aoVoltar = () => document.visibilityState === "visible" && reler();
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      vivo = false;
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [chaveItens, usuarioId]);

  // Depois de um clique o cartão fica na tela com o resultado, mesmo que tudo tenha sido liberado.
  if (!estado || (!mensagem && !deveMostrarCartao({ role, estado, dispensadoEm, agora: Date.now() }))) return null;

  const acao = acaoPrincipal(role, estado);
  const temNegada = itens.some((i) => estado[i] === "negada");
  const iosSemPwa = ambiente === "web" && (() => {
    const s = suportePush();
    return !s.ok && s.motivo === "ios_sem_pwa";
  })();

  const dispensar = () => {
    setMensagem(null);
    const agora = String(Date.now());
    try {
      localStorage.setItem(chaveDispensaPermissoes(usuarioId), agora);
    } catch {}
    setDispensadoEm(agora);
  };
  const abrirAjustes = async () => {
    setOcupado(true);
    try {
      const abriu = await abrirAjustesApp();
      setMensagem(abriu ? null : { tipo: "erro", texto: `Não deu para abrir os ajustes daqui. ${ajudaNegada(ambiente)}${ambiente !== "web" ? " Atualize o app BION para ter o botão de ajustes." : ""}` });
    } finally {
      setOcupado(false);
    }
  };
  const executar = async () => {
    setOcupado(true);
    setMensagem(null);
    try {
      if (acao === "ajustes") {
        await abrirAjustes();
        return;
      }
      const r = await pedirPermissoes(itens, { usuarioId, chaveVapid: chave });
      setEstado(r.estado);
      setMensagem(mensagemDoPedido({ ambiente, temPlugin: r.temPlugin, itens, estado: r.estado, erroNativo: r.erroNativo, erroMidia: r.erroMidia, semChavePush: r.semChavePush }));
    } catch (e) {
      // Nada falha em silêncio.
      setMensagem({ tipo: "erro", texto: `Não foi possível pedir as permissões (${(e as { message?: string } | null)?.message?.slice(0, 80) ?? "erro"}). Tente de novo.` });
    } finally {
      setOcupado(false);
    }
  };
  const podeAbrirAjustes = pluginNativo() !== null;
  const botaoAjustes = ambiente !== "web" && (acao === "ajustes" || mensagem?.tipo === "erro");

  return (
    <div role="region" aria-label="Permissões do app"
      className={`rounded-2xl border border-bion-ink/10 bg-white/80 p-4 text-bion-ink shadow-sm dark:border-bion-paper/15 dark:bg-white/5 dark:text-bion-paper ${className}`}>
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-bold">Permita o acesso para o app funcionar</p>
          <p className="mt-0.5 text-sm opacity-75">
            {itens.includes("camera")
              ? "Câmera e microfone para a videochamada, e notificações para avisar quando a consulta for começar."
              : "Notificações para avisar você de novidades importantes."}
          </p>
        </div>
        <button type="button" onClick={dispensar} aria-label="Agora não" className="rounded-full p-1 opacity-70 hover:opacity-100">
          <X className="h-4 w-4" />
        </button>
      </div>

      <ul className="mt-3 grid gap-1.5 text-sm">
        {itens.map((i) => {
          const Icone = ICONE[i];
          const e = estado[i];
          const ajuda = e === "indisponivel" ? (iosSemPwa && i === "notificacoes" ? "No Safari: Compartilhar › Adicionar à Tela de Início." : ajudaIndisponivel(ambiente, i)) : null;
          return (
            <li key={i} className="flex items-start gap-2">
              <Icone className="mt-0.5 h-4 w-4 shrink-0 opacity-70" aria-hidden />
              <span className="flex-1">
                {ROTULO_ITEM[i]}
                {ajuda ? <span className="block text-xs opacity-70">{ajuda}</span> : null}
              </span>
              <span className={`text-xs font-bold ${e === "concedida" ? "text-emerald-700 dark:text-emerald-400" : e === "negada" ? "text-red-700 dark:text-red-400" : "opacity-70"}`}>
                {e === "concedida" ? <><Check className="mr-0.5 inline h-3.5 w-3.5" aria-hidden />Liberado</> : e === "negada" ? "Bloqueado" : e === "pendente" ? "Falta liberar" : "Indisponível"}
              </span>
            </li>
          );
        })}
      </ul>

      {temNegada && !mensagem ? <p className="mt-2 text-xs opacity-75">{ajudaNegada(ambiente)}{ambiente !== "web" && !pluginNativo() ? " Atualize o app BION para ter o botão que abre os ajustes." : ""}</p> : null}

      {mensagem ? (
        <p role={mensagem.tipo === "erro" ? "alert" : "status"}
          className={`mt-3 rounded-xl px-3 py-2 text-sm font-medium ${mensagem.tipo === "ok" ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" : mensagem.tipo === "erro" ? "bg-red-500/10 text-red-800 dark:text-red-300" : "bg-amber-500/10 text-amber-900 dark:text-amber-200"}`}>
          {mensagem.texto}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {acao === "pedir" ? (
          <button type="button" onClick={executar} disabled={ocupado}
            className="rounded-full bg-bion-ink px-4 py-2 text-sm font-bold text-bion-paper disabled:opacity-60 dark:bg-bion-paper dark:text-bion-ink">
            {ocupado ? "Aguarde…" : "Permitir acesso"}
          </button>
        ) : null}
        {botaoAjustes && podeAbrirAjustes ? (
          <button type="button" onClick={abrirAjustes} disabled={ocupado}
            className="rounded-full border border-bion-ink/30 px-4 py-2 text-sm font-bold disabled:opacity-60 dark:border-bion-paper/40">
            Abrir ajustes do app
          </button>
        ) : null}
        {mensagem && acao === null ? (
          <button type="button" onClick={dispensar}
            className="rounded-full border border-bion-ink/30 px-4 py-2 text-sm font-bold dark:border-bion-paper/40">
            Fechar
          </button>
        ) : null}
      </div>
    </div>
  );
}
