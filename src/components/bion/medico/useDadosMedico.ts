"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useBion } from "@/lib/bion-store";
import { diaFusoClinica, instanteFusoClinica } from "@/lib/bion-tipos";
import {
  concluidas30d,
  contarAcoesPacienteHoje,
  deveVigiarPresenca,
  ehDoMedico,
  pacientesOrdenados,
  pontosReceita,
  proximaConsulta,
  resumoHoje,
  type EventoMedico,
  type RespostaReceita,
} from "./metricas";
import type { DadosPessoaisMedico } from "./dados-pessoais";
import type { CampoRecebimento, PixTipo, RecebimentoWire, TitularTipo } from "@/lib/server/recebimento";
import type { RetidoWire, ReembolsoWire, TransferenciaWire, TotaisWire, ModeloPagamentoWire } from "@/lib/recebimento-modelo";
import type { ResumoAvaliacoesExato } from "@/lib/avaliacoes-resumo";

/** Evento de janela: algo mudou na agenda do médico (ex.: "Cancelar agenda do dia"). */
export const EVENTO_DADOS_MEDICO = "bion-medico:dados-alterados";
export function avisarDadosMedicoAlterados() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_DADOS_MEDICO));
}

export type Recurso<T> = { dados: T | null; carregando: boolean; erro: string | null; recarregar: () => void };

/**
 * GET JSON somente leitura com estados de carregamento/erro. Recarrega quando
 * `url` muda, quando `versao` muda e no EVENTO_DADOS_MEDICO. Mantém o último
 * dado bom durante a recarga (o card não "pisca").
 */
function useRecurso<T>(url: string | null, versao: string): Recurso<T> {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pedido, setPedido] = useState(0);
  /** Chave do último pedido que terminou (com sucesso ou erro). */
  const [resolvida, setResolvida] = useState<string | null>(null);
  const recarregar = useCallback(() => setPedido((n) => n + 1), []);
  const chave = url ? `${url}#${versao}#${pedido}` : null;
  const carregando = chave !== null && resolvida !== chave;

  useEffect(() => {
    window.addEventListener(EVENTO_DADOS_MEDICO, recarregar);
    return () => window.removeEventListener(EVENTO_DADOS_MEDICO, recarregar);
  }, [recarregar]);

  useEffect(() => {
    if (!url || !chave) return;
    const ctrl = new AbortController();
    fetch(url, { headers: { "Content-Type": "application/json" }, signal: ctrl.signal })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as (T & { erro?: string }) | null;
        if (ctrl.signal.aborted) return;
        if (!res.ok || !json) {
          setErro(json?.erro ?? "Não foi possível carregar agora.");
        } else {
          setDados(json);
          setErro(null);
        }
        setResolvida(chave);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted || (e as Error)?.name === "AbortError") return;
        setErro("Falha de conexão com o servidor.");
        setResolvida(chave);
      });
    return () => ctrl.abort();
  }, [url, chave]);

  return { dados, carregando, erro, recarregar };
}

/** "Agora" que avança a cada `passoMs` (listas do dia, próxima consulta). */
export function useAgora(passoMs = 30_000) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), passoMs);
    return () => clearInterval(id);
  }, [passoMs]);
  return agora;
}

/**
 * Item 22 — o paciente da consulta já entrou na sala de espera?
 * Polling leve no modo SÓ LEITURA da sala (`?espiar=1`: não grava presença
 * nem consome sinais), que devolve `outroOnline` a partir da PresencaSala
 * com ping fresco (25 s no servidor). Intervalo de 20 s para acompanhar
 * essa frescura. `consultaId` null = não vigia (fora da janela ou sem
 * próxima consulta): nenhum pedido é feito. Erro de rede mantém o último
 * valor conhecido em vez de piscar o aviso.
 */
export function usePacienteNaSala(consultaId: string | null): boolean {
  const [naSala, setNaSala] = useState(false);
  // A consulta vigiada mudou: ajusta o estado na renderização (padrão
  // recomendado) em vez de setState síncrono dentro do efeito — isso
  // gerava o lint em useDadosMedico.ts:97.
  const [idVigiado, setIdVigiado] = useState(consultaId);
  if (idVigiado !== consultaId) {
    setIdVigiado(consultaId);
    setNaSala(false);
  }
  useEffect(() => {
    if (!consultaId) return;
    const ctrl = new AbortController();
    let vivo = true;
    const vigiar = () => {
      fetch(`/api/telemedicina/${encodeURIComponent(consultaId)}/sala?espiar=1`, {
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
      })
        .then(async (res) => {
          const json = (await res.json().catch(() => null)) as { outroOnline?: boolean } | null;
          if (!vivo || !res.ok || !json) return;
          setNaSala(json.outroOnline === true);
        })
        .catch(() => {
          /* rede falhou: mantém o último valor */
        });
    };
    vigiar();
    const id = setInterval(vigiar, 20_000);
    return () => {
      vivo = false;
      ctrl.abort();
      clearInterval(id);
    };
  }, [consultaId]);
  return naSala;
}

/**
 * Junta o store (somente leitura) e as métricas puras do médico.
 * Tudo deriva de dados reais do bootstrap — nenhum valor de reserva.
 */
export function useDadosMedico() {
  const { sessao, consultas, medicos, pacientes, avaliacoes, mensagens, anamneses, naoLidas, carregando } = useBion();
  const agora = useAgora();

  const minhas = useMemo(
    () => consultas.filter((c) => ehDoMedico(c, sessao)),
    [consultas, sessao],
  );

  /** Perfil do próprio médico (diretório só traz médicos ATIVOS: pendente = undefined). */
  const medico = useMemo(
    () => (sessao.id ? medicos.find((m) => m.id === sessao.id) : undefined),
    [medicos, sessao.id],
  );

  const proxima = useMemo(() => proximaConsulta(minhas, agora), [minhas, agora]);
  // Item 22: presença do paciente na sala da PRÓXIMA consulta — a vigia só
  // roda com a sala aberta (fora da janela o paciente nem consegue entrar).
  const pacienteNaSala = usePacienteNaSala(
    proxima && deveVigiarPresenca(proxima.ts, agora) ? proxima.id : null,
  );
  const hoje = useMemo(() => resumoHoje(minhas, agora), [minhas, agora]);
  /** Muda quando alguma consulta do médico muda (status/data/reserva): recarrega eventos e receita. */
  const versaoAgenda = useMemo(
    () =>
      minhas
        .map((c) => `${c.id}:${c.status}:${c.ts}:${c.pago ? 1 : 0}:${c.remarcacaoPendente?.expiraEm ?? ""}`)
        .sort()
        .join("|"),
    [minhas],
  );
  const ehMedico = sessao.role === "medico";

  // Hoje (fuso da clínica): [00:00, 24:00) — eventos com data original de hoje.
  const hojeIso = diaFusoClinica(0).iso;
  const urlEventos = useMemo(() => {
    if (!ehMedico) return null;
    const d = diaFusoClinica(0);
    const inicio = instanteFusoClinica(d.ano, d.mes, d.dia);
    const fim = inicio + 86_400_000;
    return `/api/medico/eventos?de=${encodeURIComponent(new Date(inicio).toISOString())}&ate=${encodeURIComponent(new Date(fim).toISOString())}`;
    // hojeIso: troca de dia à meia-noite
  }, [ehMedico, hojeIso]);
  const eventos = useRecurso<{ eventos: EventoMedico[] }>(urlEventos, versaoAgenda);
  const acoesPaciente = useMemo(
    () => (eventos.dados ? contarAcoesPacienteHoje(eventos.dados.eventos, agora) : null),
    [eventos.dados, agora],
  );

  // Receita líquida: últimos 30 dias até hoje.
  const urlReceita = useMemo(
    () => (ehMedico ? `/api/medico/receita?de=${diaFusoClinica(-29).iso}&ate=${hojeIso}` : null),
    [ehMedico, hojeIso],
  );
  const receitaRecurso = useRecurso<RespostaReceita>(urlReceita, versaoAgenda);
  const receita = useMemo(
    () => ({
      pontos: pontosReceita(receitaRecurso.dados),
      totais: receitaRecurso.dados?.totais ?? null,
      // B-3: percentual da regra que o servidor devolve — o rótulo da
      // comissão não mente se a regra mudar (antes: "10%" fixo no código).
      comissaoPct: receitaRecurso.dados?.regra.comissaoPct ?? 10,
      carregando: receitaRecurso.carregando,
      erro: receitaRecurso.erro,
      recarregar: receitaRecurso.recarregar,
    }),
    [receitaRecurso.dados, receitaRecurso.carregando, receitaRecurso.erro, receitaRecurso.recarregar],
  );
  // Dados pessoais PRIVADOS do próprio médico (GET /api/medico/perfil) —
  // fora do store/diretório público de propósito (pacientes recebem medicoWire).
  const dadosPessoaisRecurso = useRecurso<{ dados: DadosPessoaisMedico }>(ehMedico ? "/api/medico/perfil" : null, "");
  const dadosPessoais = useMemo(
    () => ({
      dados: dadosPessoaisRecurso.dados?.dados ?? null,
      carregando: dadosPessoaisRecurso.carregando,
      erro: dadosPessoaisRecurso.erro,
      recarregar: dadosPessoaisRecurso.recarregar,
    }),
    [dadosPessoaisRecurso.dados, dadosPessoaisRecurso.carregando, dadosPessoaisRecurso.erro, dadosPessoaisRecurso.recarregar],
  );
  // Renovações de receita aguardando resposta: MESMO endpoint da tela de
  // renovações (GET /api/medico/renovacoes; padrão = só pendentes). Só a
  // CONTAGEM é exposta aqui — a lista completa é da sobreposição de
  // renovações. null = ainda não carregou (a TelaInicio não mostra a
  // pendência enquanto não sabe, para não piscar um número errado).
  const renovacoesRecurso = useRecurso<{ pedidos: readonly unknown[] }>(
    ehMedico ? "/api/medico/renovacoes" : null,
    "",
  );
  const renovacoesPendentes = renovacoesRecurso.dados ? renovacoesRecurso.dados.pedidos.length : null;
  const atendimentos30d = useMemo(() => concluidas30d(minhas, agora), [minhas, agora]);
  const listaPacientes = useMemo(() => pacientesOrdenados(minhas, pacientes, agora), [minhas, pacientes, agora]);

  const naoLidasPorPaciente = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const m of mensagens) {
      if (m.paraId === sessao.id && !m.lida) mapa.set(m.deId, (mapa.get(m.deId) ?? 0) + 1);
    }
    return mapa;
  }, [mensagens, sessao.id]);

  /** O bootstrap já escopa por medicoId; aqui só ordena (mais recentes primeiro). */
  const minhasAvaliacoes = useMemo(() => [...avaliacoes].sort((a, b) => b.ts - a.ts), [avaliacoes]);

  return {
    sessao,
    /** M-13: carga inicial em andamento — as listas não devem dizer "vazio". */
    carregando,
    agora,
    medico,
    minhas,
    proxima,
    /** Item 22: o paciente da próxima consulta já está na sala de espera. */
    pacienteNaSala,
    /** Não lidas da central de notificações (item 12): selo do sino. */
    notificacoesNaoLidas: naoLidas,
    hoje,
    /** Remarcadas/canceladas HOJE pelo paciente (null enquanto carrega ou em erro). */
    acoesPaciente,
    acoesPacienteEstado: { carregando: eventos.carregando, erro: eventos.erro, recarregar: eventos.recarregar },
    receita,
    /** Data de nascimento, sexo, telefone e CNPJ do próprio médico (privados). */
    dadosPessoais,
    /** Quantos pedidos de renovação aguardam resposta (null = carregando). */
    renovacoesPendentes,
    atendimentos30d,
    listaPacientes,
    naoLidasPorPaciente,
    avaliacoes: minhasAvaliacoes,
    anamneses,
  };
}

export type DadosMedico = ReturnType<typeof useDadosMedico>;

/**
 * Resumo EXATO das avaliações recebidas (GET /api/medico/avaliacoes/resumo).
 * M-09 da auditoria: o bootstrap entrega no máximo 200 avaliações, então a
 * tela "Suas avaliações" precisa desta conta feita no banco para não mostrar
 * total/média/distribuição de um recorte. `null` = ainda carregando ou erro
 * (a tela cai no resumo da lista, como antes).
 */
export function useResumoAvaliacoes(): {
  resumo: ResumoAvaliacoesExato | null;
  carregando: boolean;
  erro: string | null;
  recarregar: () => void;
} {
  const { sessao, avaliacoes } = useBion();
  // Nova avaliação muda a quantidade ou a maior data: refaz a conta.
  const versao = useMemo(
    () => `${avaliacoes.length}:${avaliacoes.reduce((maior, a) => Math.max(maior, a.ts), 0)}`,
    [avaliacoes],
  );
  const r = useRecurso<{ resumo: ResumoAvaliacoesExato }>(
    sessao.role === "medico" ? "/api/medico/avaliacoes/resumo" : null,
    versao,
  );
  return { resumo: r.dados?.resumo ?? null, carregando: r.carregando, erro: r.erro, recarregar: r.recarregar };
}

/** Dia inteiro bloqueado pelo próprio médico (folga/férias). */
export type BloqueioAgendaMedico = { dia: string; motivo: string; criadoEm: string };

/**
 * Dias bloqueados do PRÓPRIO médico, de hoje em diante
 * (GET /api/medico/agenda/bloqueios). Recarrega no EVENTO_DADOS_MEDICO.
 * `porDia`: "AAAA-MM-DD" → bloqueio (motivo é privado do médico).
 */
export function useBloqueiosAgenda() {
  const { sessao } = useBion();
  const r = useRecurso<{ bloqueios: BloqueioAgendaMedico[] }>(
    sessao.role === "medico" ? "/api/medico/agenda/bloqueios" : null,
    "",
  );
  const porDia = useMemo(
    () => new Map((r.dados?.bloqueios ?? []).map((b) => [b.dia, b] as const)),
    [r.dados],
  );
  return { porDia, carregando: r.carregando, erro: r.erro, recarregar: r.recarregar };
}

/** Corpo do PUT /api/medico/recebimento (o servidor normaliza e valida). */
export type RecebimentoEntrada = {
  pixTipo: PixTipo;
  pixChave: string;
  titularTipo: TitularTipo;
  titularNome: string;
  titularDocumento: string;
};

export type ResultadoSalvarRecebimento =
  | { ok: true; alterado: boolean }
  | { ok: false; erro: string; campo?: CampoRecebimento };

/**
 * Chave PIX de recebimento do PRÓPRIO médico (GET/PUT
 * /api/medico/recebimento). Só máscaras chegam ao cliente; fora do
 * store/bootstrap de propósito. `salvar` grava e recarrega.
 */
export function useRecebimento() {
  const { sessao } = useBion();
  const r = useRecurso<{ recebimento: RecebimentoWire | null; perfilTemCnpj: boolean }>(
    sessao.role === "medico" ? "/api/medico/recebimento" : null,
    "",
  );
  const [salvando, setSalvando] = useState(false);
  const { recarregar } = r;

  const salvar = useCallback(
    async (entrada: RecebimentoEntrada): Promise<ResultadoSalvarRecebimento> => {
      setSalvando(true);
      try {
        const res = await fetch("/api/medico/recebimento", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entrada),
        });
        const json = (await res.json().catch(() => null)) as
          | { erro?: string; campo?: CampoRecebimento; alterado?: boolean }
          | null;
        if (!res.ok) return { ok: false, erro: json?.erro ?? "Não foi possível salvar agora.", campo: json?.campo };
        recarregar();
        return { ok: true, alterado: json?.alterado !== false };
      } catch {
        return { ok: false, erro: "Falha de conexão com o servidor." };
      } finally {
        setSalvando(false);
      }
    },
    [recarregar],
  );

  return {
    /** null = ainda não cadastrou (ou carregando/erro: veja `carregando`/`erro`). */
    recebimento: r.dados?.recebimento ?? null,
    /** Sem CNPJ no perfil, titular PJ não é aceito. */
    perfilTemCnpj: r.dados?.perfilTemCnpj ?? false,
    /** true depois da primeira resposta boa. */
    carregado: r.dados !== null,
    carregando: r.carregando,
    erro: r.erro,
    recarregar,
    salvando,
    salvar,
  };
}


/* ---------- Repasses do próprio médico -------------------------------- */

export type TotaisRepasseWire = {
  brutoCentavos: number;
  comissaoCentavos: number;
  taxasCentavos: number;
  reembolsosCentavos: number;
  multasCentavos: number;
  ajustesCentavos: number;
  liquidoCentavos: number;
};

export type RepasseResumo = {
  id: string;
  competencia: string;
  status: string;
  brutoCentavos: number;
  comissaoCentavos: number;
  taxasCentavos: number;
  reembolsosCentavos: number;
  multasCentavos: number;
  ajustesCentavos: number;
  liquidoCentavos: number;
  itens: number;
  fechadoEm: string | null;
  pagoEm: string | null;
};

export type PreviaRepasseWire = {
  competencia: string;
  corte: string;
  totais: TotaisRepasseWire;
  ajustesPendentesRestantesCentavos: number;
  itens: {
    tipo: string;
    data: string;
    brutoCentavos: number;
    comissaoCentavos: number;
    taxasCentavos: number;
    reembolsosCentavos: number;
    multasCentavos: number;
    liquidoCentavos: number;
  }[];
  ajustes: { valorCentavos: number; aplicadoCentavos: number }[];
};

export type ListaRepasses = {
  /**
   * Modelo novo — contrato-api-pagamento-2111.md, seção 2. `modelo` diz qual
   * modelo o servidor está usando. Todos os campos abaixo são opcionais: a
   * rota legada (main, sem BION_PAGAMENTO_RETIDO=1) não os devolve, e o cliente
   * precisa abrir o histórico mesmo assim. Com a chave ligada o servidor do
   * Admin (#259) passa a devolver `retido`, `transferencias`, `reembolsos` e
   * `totais`; sem dado, o bloco fica escondido. Nenhum número é inventado.
   */
  modelo?: ModeloPagamentoWire;
  retido?: RetidoWire;
  transferencias?: TransferenciaWire[];
  reembolsos?: ReembolsoWire[];
  totais?: TotaisWire;
  /** Aviso geral (presente nos dois modelos). */
  aviso: string;
  /** Nota do bloco legado; os campos abaixo somem quando o Admin ligar o novo. */
  avisoModeloAnterior?: string;
  /** Campos do modelo anterior (PIX): presentes só em `modelo: "legado"`. */
  saldoCentavos?: number;
  temChavePix?: boolean;
  previa?: PreviaRepasseWire;
  repasses?: RepasseResumo[];
  /**
   * Cobrança direta (modelo anterior): valor COBRADO na conta Stripe do
   * médico (bruto − reembolsos, antes da comissão de 10% e da taxa do
   * Stripe). Não é o valor recebido nem repasse a receber.
   */
  recebidoDiretoStripe?: {
    aviso: string;
    totais: { brutoCentavos: number; reembolsosCentavos: number; liquidoCentavos: number };
    itens: { tipo: string; data: string; brutoCentavos: number; reembolsosCentavos: number }[];
  };
};

export type ItemRepasseDetalhe = {
  tipo: string;
  data: string;
  paciente: string;
  brutoCentavos: number;
  comissaoCentavos: number;
  taxasCentavos: number;
  reembolsosCentavos: number;
  multasCentavos: number;
  liquidoCentavos: number;
};

export type RepasseDetalhe = {
  id: string;
  competencia: string;
  status: string;
  brutoCentavos: number;
  comissaoCentavos: number;
  taxasCentavos: number;
  reembolsosCentavos: number;
  multasCentavos: number;
  ajustesCentavos: number;
  liquidoCentavos: number;
  fechadoEm: string | null;
  pagoEm: string | null;
  comprovanteUrl: string | null;
  pixUsado: { pixTipo: string; chaveMascarada: string; titularNome: string | null } | null;
  itens: ItemRepasseDetalhe[];
  ajustes: { motivo: string; valorCentavos: number; valorAplicadoCentavos: number; criadoEm: string }[];
};

/**
 * Histórico e prévia dos repasses do PRÓPRIO médico
 * (GET /api/medico/repasses e /api/medico/repasses/[id]).
 * Recarrega no EVENTO_DADOS_MEDICO.
 */
export function useRepasses() {
  const { sessao } = useBion();
  const r = useRecurso<ListaRepasses>(sessao.role === "medico" ? "/api/medico/repasses" : null, "");
  const [detalhe, setDetalhe] = useState<RepasseDetalhe | null>(null);
  const [detalheCarregando, setDetalheCarregando] = useState(false);
  const [detalheErro, setDetalheErro] = useState<string | null>(null);

  const carregarDetalhe = useCallback(async (id: string) => {
    setDetalheCarregando(true);
    setDetalheErro(null);
    try {
      const res = await fetch(`/api/medico/repasses/${encodeURIComponent(id)}`, {
        headers: { "Content-Type": "application/json" },
      });
      const json = (await res.json().catch(() => null)) as
        | { repasse?: RepasseDetalhe; erro?: string }
        | null;
      if (!res.ok || !json?.repasse) {
        setDetalhe(null);
        setDetalheErro(json?.erro ?? "Não foi possível carregar o detalhe.");
        return null;
      }
      setDetalhe(json.repasse);
      return json.repasse;
    } catch {
      setDetalhe(null);
      setDetalheErro("Falha de conexão com o servidor.");
      return null;
    } finally {
      setDetalheCarregando(false);
    }
  }, []);

  const limparDetalhe = useCallback(() => {
    setDetalhe(null);
    setDetalheErro(null);
  }, []);

  return {
    lista: r.dados,
    carregando: r.carregando,
    erro: r.erro,
    recarregar: r.recarregar,
    detalhe,
    detalheCarregando,
    detalheErro,
    carregarDetalhe,
    limparDetalhe,
  };
}

/** Status da conta Stripe (Connect) do PRÓPRIO médico (GET /api/medico/stripe/conta). */
export type ContaStripeWire = {
  temConta: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  pronta: boolean;
  atualizadoEm: string | null;
  /** requirements.disabled_reason do Stripe. */
  motivoBloqueio: string | null;
  /** requirements.currently_due.length (pendências no Stripe). */
  pendencias: number;
  connectAtivo: boolean;
  tipoConta: "standard" | "express";
};

/**
 * Conta Stripe do médico + início/continuação do onboarding. `iniciar` pede o
 * link (POST /api/medico/stripe/conta/link, cria a conta se faltar) e
 * redireciona para o Stripe; o retorno volta para ?painel=perfil.
 */
export function useContaStripe() {
  const { sessao } = useBion();
  const r = useRecurso<ContaStripeWire>(sessao.role === "medico" ? "/api/medico/stripe/conta" : null, "");
  const [abrindo, setAbrindo] = useState(false);
  const iniciar = useCallback(async (): Promise<{ ok: boolean; erro?: string }> => {
    setAbrindo(true);
    try {
      const res = await fetch("/api/medico/stripe/conta/link", { method: "POST", headers: { "Content-Type": "application/json" } });
      const json = (await res.json().catch(() => null)) as { url?: string; erro?: string } | null;
      if (!res.ok || !json?.url) return { ok: false, erro: json?.erro ?? "Não foi possível abrir o cadastro no Stripe agora." };
      window.location.assign(json.url);
      return { ok: true };
    } catch {
      return { ok: false, erro: "Falha de conexão com o servidor." };
    } finally {
      setAbrindo(false);
    }
  }, []);
  return { conta: r.dados, carregando: r.carregando, erro: r.erro, recarregar: r.recarregar, abrindo, iniciar };
}
