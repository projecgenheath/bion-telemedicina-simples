"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  bancoTemConteudo,
  mesclarCampoConta,
  normalizarBancoKits,
  normalizarModelosMensagem,
} from "@/lib/atalhos-medico";
import {
  chaveKits,
  gravarBancoKits,
  lerBancoKits,
  type ArmazenamentoKits,
  type BancoKits,
} from "@/lib/kits-prescricao";
import {
  carregarModelos,
  juntarModelos,
  limparModelosLocais,
  normalizarModelosEvolucao,
  type ModeloEvolucao,
} from "./evolucao/modelos-evolucao";

const EVENTO_KITS = "bion-medico-kits";
/** Sobe quando o aparelho grava, para um GET antigo não apagar o que acabou de ser salvo. */
let geracaoModelos = 0;
let geracaoKits = 0;
let geracaoModelosEvolucao = 0;

export const armazenamentoLocal: ArmazenamentoKits = {
  getItem: (k) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* sem persistência neste aparelho */
    }
  },
};

function lerModelosLocal(chave: string): string[] {
  try {
    return normalizarModelosMensagem(JSON.parse(armazenamentoLocal.getItem(chave) ?? "[]"));
  } catch {
    return [];
  }
}

function gravarModelosLocal(chave: string, lista: string[]) {
  armazenamentoLocal.setItem(chave, JSON.stringify(lista));
}

/**
 * Edição que ainda NÃO chegou à conta (sem rede). Marcada antes do envio e
 * desmarcada só com o OK do servidor. Na próxima abertura, o que está no
 * aparelho sobe em vez de ser trocado pelo valor antigo da conta — antes,
 * um kit criado sem rede sumia quando a conta já tinha algum kit.
 */
type CampoAtalho = "modelosMensagem" | "bancoKits";
const chavePendente = (medicoId: string, campo: CampoAtalho) => `bion-atalhos-pendente:${medicoId}:${campo}`;
function marcarPendente(medicoId: string, campo: CampoAtalho, pendente: boolean) {
  try {
    if (pendente) window.localStorage.setItem(chavePendente(medicoId, campo), "1");
    else window.localStorage.removeItem(chavePendente(medicoId, campo));
  } catch {
    /* sem storage */
  }
}
const estaPendente = (medicoId: string, campo: CampoAtalho) => armazenamentoLocal.getItem(chavePendente(medicoId, campo)) === "1";

type Conta = {
  modelosMensagem: unknown;
  bancoKits: unknown;
  modelosEvolucao: unknown;
  existe: boolean;
};

async function lerConta(): Promise<Conta | null> {
  const res = await fetch("/api/medico/atalhos", { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return null;
  return (await res.json().catch(() => null)) as Conta | null;
}

async function gravarConta(corpo: {
  modelosMensagem?: string[];
  bancoKits?: BancoKits;
  modelosEvolucao?: ModeloEvolucao[];
}): Promise<boolean> {
  const res = await fetch("/api/medico/atalhos", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  }).catch(() => null);
  return !!res?.ok;
}

/** Modelos de mensagem: conta primeiro; aparelho sobe só se a conta está vazia. */
export function useModelosMensagemConta(medicoId: string | undefined) {
  const chave = medicoId ? `bion:modelos-medico:${medicoId}` : "";
  // lista: null = ainda vale o que está guardado no aparelho; depois da
  // primeira sincronização (ou de uma edição) guarda a lista decidida.
  const [lista, setLista] = useState<string[] | null>(null);
  const [naConta, setNaConta] = useState(false);
  // Modelos locais do aparelho lidos como fonte externa: [] no servidor e na
  // hidratação, o valor real no cliente logo depois (como o efeito fazia).
  const lerLocal = useCallback(() => (chave ? JSON.stringify(lerModelosLocal(chave)) : "[]"), [chave]);
  const localJson = useSyncExternalStore(assinarNada, lerLocal, () => "[]");
  // Troca (ou falta) de médico/chave: volta a valer o aparelho da nova chave
  // durante a renderização, sem manter atalhos do médico anterior.
  const [chaveVista, setChaveVista] = useState(chave);
  if (chaveVista !== chave) {
    setChaveVista(chave);
    setLista(null);
    setNaConta(false);
  }

  useEffect(() => {
    if (!medicoId || !chave) {
      return;
    }
    let vivo = true;
    const visto = geracaoModelos;
    (async () => {
      const conta = await lerConta();
      if (!vivo || geracaoModelos !== visto) return;
      if (!conta) {
        setNaConta(false);
        return;
      }
      const servidor = normalizarModelosMensagem(conta.modelosMensagem);
      const local = lerModelosLocal(chave);
      const pendente = estaPendente(medicoId, "modelosMensagem");
      const decisao = pendente
        ? { valor: local, enviarLocal: true }
        : mesclarCampoConta(servidor, local, (itens) => itens.length === 0);
      if (decisao.enviarLocal) {
        const enviou = await gravarConta({ modelosMensagem: local });
        if (enviou && pendente && geracaoModelos === visto) marcarPendente(medicoId, "modelosMensagem", false);
        if (!vivo || geracaoModelos !== visto) return;
        setLista(local);
        setNaConta(enviou);
        return;
      }
      geracaoModelos += 1;
      setLista(decisao.valor);
      gravarModelosLocal(chave, decisao.valor);
      setNaConta(true);
    })();
    return () => {
      vivo = false;
    };
  }, [chave, medicoId]);

  const substituir = useCallback(
    async (nova: string[]) => {
      if (!medicoId || !chave) return false;
      const limpa = normalizarModelosMensagem(nova);
      geracaoModelos += 1;
      setLista(limpa);
      gravarModelosLocal(chave, limpa);
      marcarPendente(medicoId, "modelosMensagem", true);
      const minha = geracaoModelos;
      const enviou = await gravarConta({ modelosMensagem: limpa });
      if (enviou && minha === geracaoModelos) marcarPendente(medicoId, "modelosMensagem", false);
      setNaConta(enviou);
      return enviou;
    },
    [chave, medicoId],
  );

  const listaVisivel = !chave ? [] : (lista ?? (JSON.parse(localJson) as string[]));
  return { lista: listaVisivel, naConta, substituir };
}

const assinarNada = () => () => {};

/**
 * Kits e pacotes. Cada gravação lê o aparelho de novo, para uma seção não
 * apagar o que a outra acabou de salvar. A conta recebe o banco inteiro.
 */
export function useBancoKitsConta(medicoId: string) {
  const [banco, setBanco] = useState<BancoKits>({ kits: [], pacotes: [], exemplosOcultos: [] });
  const [naConta, setNaConta] = useState(false);

  useEffect(() => {
    let vivo = true;
    const aplicarLocal = () => {
      if (vivo) setBanco(lerBancoKits(armazenamentoLocal, medicoId));
    };
    aplicarLocal();
    const aoMudar = (evento: Event) => {
      const id = (evento as CustomEvent<string>).detail;
      if (!id || id === medicoId) aplicarLocal();
    };
    window.addEventListener(EVENTO_KITS, aoMudar);
    const visto = geracaoKits;
    (async () => {
      const conta = await lerConta();
      if (!vivo || geracaoKits !== visto) return;
      if (!conta) {
        setNaConta(false);
        return;
      }
      const servidor = normalizarBancoKits(conta.bancoKits);
      const local = lerBancoKits(armazenamentoLocal, medicoId);
      const pendente = estaPendente(medicoId, "bancoKits");
      const decisao = pendente
        ? { valor: local, enviarLocal: true }
        : mesclarCampoConta(servidor, local, (b) => !bancoTemConteudo(b));
      if (decisao.enviarLocal) {
        const enviou = await gravarConta({ bancoKits: local });
        if (enviou && pendente && geracaoKits === visto) marcarPendente(medicoId, "bancoKits", false);
        if (!vivo || geracaoKits !== visto) return;
        setBanco(local);
        setNaConta(enviou);
        return;
      }
      if (geracaoKits !== visto) return;
      geracaoKits += 1;
      gravarBancoKits(armazenamentoLocal, medicoId, decisao.valor);
      setBanco(decisao.valor);
      setNaConta(true);
      window.dispatchEvent(new CustomEvent(EVENTO_KITS, { detail: medicoId }));
    })();
    return () => {
      vivo = false;
      window.removeEventListener(EVENTO_KITS, aoMudar);
    };
  }, [medicoId]);

  const persistir = useCallback(
    async (mutar: (atual: BancoKits) => BancoKits) => {
      geracaoKits += 1;
      const atual = lerBancoKits(armazenamentoLocal, medicoId);
      const novo = normalizarBancoKits(mutar(atual));
      gravarBancoKits(armazenamentoLocal, medicoId, novo);
      setBanco(novo);
      window.dispatchEvent(new CustomEvent(EVENTO_KITS, { detail: medicoId }));
      marcarPendente(medicoId, "bancoKits", true);
      const minha = geracaoKits;
      const enviou = await gravarConta({ bancoKits: novo });
      if (enviou && minha === geracaoKits) marcarPendente(medicoId, "bancoKits", false);
      setNaConta(enviou);
      return enviou;
    },
    [medicoId],
  );

  return { banco, persistir, naConta, chave: chaveKits(medicoId) };
}

/**
 * Modelos de evolução: fonte é a CONTA (coluna modelosEvolucao da
 * AtalhoMedico). Antes ficavam só no localStorage deste aparelho — texto
 * clínico sem prazo e sem limpeza no logout (decisão do Alisson de 29/11:
 * guardar no banco).
 *
 * Primeira sincronização: a lista da conta e a do aparelho são JUNTADAS (sem
 * perder modelo de nenhum dos dois) e sobem. Deu certo → o aparelho é limpo.
 * Sem rede → o que já estava no aparelho aparece e a tela avisa que não subiu.
 */
export function useModelosEvolucaoConta(medicoId: string | undefined) {
  const [lista, setLista] = useState<ModeloEvolucao[]>([]);
  const [naConta, setNaConta] = useState(false);

  useEffect(() => {
    if (!medicoId) return;
    let vivo = true;
    const visto = geracaoModelosEvolucao;
    (async () => {
      const local = carregarModelos();
      const conta = await lerConta();
      if (!vivo || geracaoModelosEvolucao !== visto) return;
      if (!conta) {
        // Sem conta agora: mostra o legado do aparelho e não apaga nada.
        setLista(local);
        setNaConta(false);
        return;
      }
      const servidor = normalizarModelosEvolucao(conta.modelosEvolucao);
      const juntos = juntarModelos(servidor, local);
      const subiu = JSON.stringify(juntos) === JSON.stringify(servidor) ? true : await gravarConta({ modelosEvolucao: juntos });
      if (!vivo || geracaoModelosEvolucao !== visto) return;
      setLista(juntos);
      if (subiu) {
        limparModelosLocais();
        setNaConta(true);
      } else {
        // Não subiu: mantém o aparelho e avisa pela tela.
        setNaConta(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [medicoId]);

  const substituir = useCallback(
    async (nova: ModeloEvolucao[]) => {
      if (!medicoId) return false;
      const limpa = normalizarModelosEvolucao(nova);
      geracaoModelosEvolucao += 1;
      const enviou = await gravarConta({ modelosEvolucao: limpa });
      setNaConta(enviou);
      if (enviou) {
        // Só mostra o que a conta confirmou: falha de rede não deixa modelo
        // fantasma na lista.
        setLista(limpa);
        limparModelosLocais();
      }
      return enviou;
    },
    [medicoId],
  );

  return { lista, naConta, substituir };
}
