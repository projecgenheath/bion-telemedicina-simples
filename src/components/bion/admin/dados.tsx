"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useBion } from "@/lib/bion-store";
import type { PainelResposta } from "@/lib/painel-forma";
import { montarFila, type ItemFila, type EsperasMedicoResposta, type EvolucaoPendenteResposta, type NaoAtendidasResposta, type ReembolsosResposta, type RenovacoesPendentesResposta, type RepassesResposta, type SemDesfechoResposta } from "./metricas";

/**
 * Dados reais do admin que NÃO vêm no bootstrap: repasses a pagar,
 * reembolsos em análise, pacientes esperando o médico, consultas sem desfecho há mais de 24 h e chamadas
 * não atendidas nas últimas 24 h (rotas só ADMIN). O resto (consultas,
 * médicos, pacientes, chamados, auditoria) vem do store, que já é real.
 * Erro de uma rota não derruba a outra: cada bloco mostra o próprio estado.
 */
type Fonte<T> = { dados: T | null; erro: string | null; carregando: boolean };
type DadosAdmin = {
  agora: number;
  repasses: Fonte<RepassesResposta>;
  reembolsos: Fonte<ReembolsosResposta>;
  semDesfecho: Fonte<SemDesfechoResposta>;
  renovacoes: Fonte<RenovacoesPendentesResposta>;
  naoAtendidas: Fonte<NaoAtendidasResposta>;
  esperas: Fonte<EsperasMedicoResposta>;
  evolucaoPendente: Fonte<EvolucaoPendenteResposta>;
  /** Números do Início calculados no servidor (janela de 30 dias + contagem de pacientes). */
  painel: Fonte<PainelResposta>;
  fila: ItemFila[];
  /** Fila completa só depois das cinco rotas responderem (com ou sem erro). */
  filaPronta: boolean;
  atualizando: boolean;
  atualizar: () => Promise<void>;
  /**
   * Erro da última atualização manual ("Atualizar"): quando não é null, os
   * dados na tela podem estar desatualizados — o módulo mostra o aviso com
   * retry em vez de deixar número velho parecendo verdade.
   */
  erroAtualizar: string | null;
};

const Ctx = createContext<DadosAdmin | null>(null);

async function lerJson<T>(url: string): Promise<{ dados: T | null; erro: string | null }> {
  try {
    // Prazo: sem ele, uma conexão pendurada deixa o "Atualizar" girando sem fim.
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(20000) });
    const j = (await r.json().catch(() => null)) as (T & { erro?: string }) | null;
    if (!r.ok) return { dados: null, erro: j?.erro || `O servidor respondeu ${r.status}.` };
    // 2xx sem JSON não é sucesso: um proxy/página de login devolvendo HTML com
    // 200 virava "R$ 0,00" como se fosse verdade. Mesmo teste de recurso.ts.
    if (j === null) return { dados: null, erro: "O servidor respondeu sem dados. Atualize a página." };
    return { dados: j as T, erro: null };
  } catch (e) {
    const prazo = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { dados: null, erro: prazo ? "O servidor não respondeu a tempo." : "Sem conexão com o servidor." };
  }
}

/* Relógio de minuto (sem setState em efeito): "agora" para "hoje", "há X min"… */
function assinarMinuto(cb: () => void) {
  const id = window.setInterval(cb, 30_000);
  return () => window.clearInterval(id);
}
const minutoAtual = () => Math.floor(Date.now() / 60_000) * 60_000;

export function ProvedorDadosAdmin({ children }: { children: ReactNode }) {
  const { medicos, tickets, auditLogs, aplicarEstadoFresco } = useBion();
  const agora = useSyncExternalStore(assinarMinuto, minutoAtual, minutoAtual);
  const [repasses, setRepasses] = useState<Fonte<RepassesResposta>>({ dados: null, erro: null, carregando: true });
  const [reembolsos, setReembolsos] = useState<Fonte<ReembolsosResposta>>({ dados: null, erro: null, carregando: true });
  const [semDesfecho, setSemDesfecho] = useState<Fonte<SemDesfechoResposta>>({ dados: null, erro: null, carregando: true });
  const [naoAtendidas, setNaoAtendidas] = useState<Fonte<NaoAtendidasResposta>>({ dados: null, erro: null, carregando: true });
  const [esperas, setEsperas] = useState<Fonte<EsperasMedicoResposta>>({ dados: null, erro: null, carregando: true });
  const [evolucaoPendente, setEvolucaoPendente] = useState<Fonte<EvolucaoPendenteResposta>>({ dados: null, erro: null, carregando: true });
  const [renovacoes, setRenovacoes] = useState<Fonte<RenovacoesPendentesResposta>>({ dados: null, erro: null, carregando: true });
  const [painel, setPainel] = useState<Fonte<PainelResposta>>({ dados: null, erro: null, carregando: true });
  const [atualizando, setAtualizando] = useState(false);
  const [erroAtualizar, setErroAtualizar] = useState<string | null>(null);
  // Trava de reentrância: dois cliques em "Atualizar" (ou "Tentar de novo" em
  // duas telas) disparavam cargas em paralelo, e a resposta mais lenta podia
  // sobrescrever a mais nova.
  const emAtualizacao = useRef(false);

  const buscarRotas = useCallback(async () => {
    const [rp, rb, sd, na, es, ep, rn, pn] = await Promise.all([
      lerJson<RepassesResposta>("/api/admin/repasses?status=fechado"),
      lerJson<ReembolsosResposta>("/api/admin/reembolsos?status=em_analise"),
      lerJson<SemDesfechoResposta>("/api/admin/consultas/sem-desfecho"),
      lerJson<NaoAtendidasResposta>("/api/admin/consultas/chamadas-nao-atendidas"),
      lerJson<EsperasMedicoResposta>("/api/admin/consultas/esperas-medico"),
      lerJson<EvolucaoPendenteResposta>("/api/admin/consultas/evolucao-pendente"),
      lerJson<RenovacoesPendentesResposta>("/api/admin/renovacoes/pendentes"),
      lerJson<PainelResposta>("/api/admin/painel"),
    ]);
    setRepasses({ ...rp, carregando: false });
    setReembolsos({ ...rb, carregando: false });
    setSemDesfecho({ ...sd, carregando: false });
    setNaoAtendidas({ ...na, carregando: false });
    setEsperas({ ...es, carregando: false });
    setEvolucaoPendente({ ...ep, carregando: false });
    setRenovacoes({ ...rn, carregando: false });
    setPainel({ ...pn, carregando: false });
    return [rp, rb, sd, na, es, ep, rn, pn];
  }, []);

  useEffect(() => {
    void buscarRotas();
  }, [buscarRotas]);

  const atualizar = useCallback(async () => {
    if (emAtualizacao.current) return;
    emAtualizacao.current = true;
    setAtualizando(true);
    setErroAtualizar(null);
    try {
      const boot = await lerJson<unknown>("/api/bootstrap");
      if (boot.dados) aplicarEstadoFresco(boot.dados);
      const rotas = await buscarRotas();
      // Antes o erro do bootstrap era descartado e o do refresh não existia:
      // "Atualizar" com falha deixava dados velhos parecendo verdade.
      const falhas = (boot.erro ? 1 : 0) + rotas.filter((r) => r.erro).length;
      if (falhas > 0) {
        setErroAtualizar(
          `Não foi possível atualizar ${falhas === 1 ? "uma fonte de dados" : `${falhas} fontes de dados`} — o que você vê pode estar desatualizado.`,
        );
      }
    } finally {
      emAtualizacao.current = false;
      setAtualizando(false);
    }
  }, [aplicarEstadoFresco, buscarRotas]);

  const fila = useMemo(
    () =>
      montarFila(
        {
          medicos,
          tickets,
          auditLogs,
          repasses: repasses.dados?.repasses ?? null,
          reembolsos: reembolsos.dados?.reembolsos ?? null,
          semDesfecho: semDesfecho.dados?.consultas ?? null,
          naoAtendidas: naoAtendidas.dados?.consultas ?? null,
          esperas: esperas.dados?.consultas ?? null,
          evolucaoPendente: evolucaoPendente.dados?.consultas ?? null,
          renovacoes: renovacoes.dados ?? null,
        },
        agora,
      ),
    [medicos, tickets, auditLogs, repasses.dados, reembolsos.dados, semDesfecho.dados, naoAtendidas.dados, esperas.dados, evolucaoPendente.dados, renovacoes.dados, agora],
  );

  const valor = useMemo<DadosAdmin>(
    () => ({
      agora,
      repasses,
      reembolsos,
      semDesfecho,
      naoAtendidas,
      esperas,
      evolucaoPendente,
      renovacoes,
      painel,
      fila,
      filaPronta: !repasses.carregando && !reembolsos.carregando && !semDesfecho.carregando && !naoAtendidas.carregando && !esperas.carregando && !evolucaoPendente.carregando && !renovacoes.carregando,
      atualizando,
      atualizar,
      erroAtualizar,
    }),
    [agora, repasses, reembolsos, semDesfecho, naoAtendidas, esperas, evolucaoPendente, renovacoes, painel, fila, atualizando, atualizar, erroAtualizar],
  );
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useDadosAdmin(): DadosAdmin {
  const v = useContext(Ctx);
  if (!v) throw new Error("useDadosAdmin fora do ProvedorDadosAdmin");
  return v;
}
