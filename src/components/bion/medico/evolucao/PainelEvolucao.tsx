"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ClipboardList, X, Check, Ruler, Download, ChevronDown, ChevronRight, Bookmark, Trash2 } from "lucide-react";
import { useBion } from "@/lib/bion-store";
import { formatarAltura, formatarPeso } from "@/lib/medidas-paciente";
import { gerarDocumentoPDF } from "@/lib/receita-pdf";
import { BotaoDitado } from "@/components/bion/BotaoDitado";
import { ROTULOS_ANAMNESE } from "@/components/bion/consulta/rotulos-anamnese";
import { CampoCidBusca } from "@/components/bion/medico/campo-cid-busca";
import { ehCampoInternoColeta, rotuloCampoColeta, textoValorColeta } from "@/components/bion/medico/triagem-valor";
import { poppins } from "../inicio/fonte-medico";
import "../sala/sala-medico.css";
import {
  adicionarModelo,
  fonteDoHistorico,
  mesclarConteudo,
  novoModelo,
  removerModelo,
  temConteudo,
} from "./modelos-evolucao";
import { useModelosEvolucaoConta } from "../useAtalhosConta";
import { lerHistoricoClinico, type ItemHistoricoClinico } from "../historico-outros";
import { AvisoConsentimentoHistorico, CartaoHistoricoClinico } from "../cartao-historico-clinico";
import { EmitirDocumentoSheet, type TipoEmissao } from "../sheets/EmitirDocumentoSheet";
import { useArrastarFechar } from "@/components/bion/paciente/useArrastarFechar";

/**
 * Painel da Evolução do médico. Folha no mesmo visual da ficha da sala:
 * entra de baixo no celular e, em tela larga, fica ao lado. Abre pelo
 * BOTÃO VISÍVEL "Evolução" na borda direita, ou ao DESLIZAR da borda
 * direita para a esquerda. Autosave do
 * rascunho no servidor (PUT /api/medico/consultas/[id]/evolucao, 1,2 s
 * depois da última edição). Histórico do paciente com outros médicos:
 * somente leitura.
 *
 * Reaproveitamento (item 16 da auditoria de melhorias): "Usar como base"
 * copia conduta + CID de uma evolução anterior DO PRÓPRIO médico (é tudo
 * o que o GET devolve das evoluções anteriores) e os modelos pessoais
 * guardam um instantâneo das seções. Os dois passam pela MESMA mescla
 * conservadora (modelos-evolucao.ts): campo vazio nunca apaga, e
 * substituir texto já digitado pede confirmação. Aplicar só preenche o
 * rascunho pelo autosave — nunca conclui nada. Modelos pessoais ficam na
 * CONTA do médico (não só no aparelho): é texto clínico.
 */

type Secao = "dados" | "triagem" | "exames" | "medicamentos" | "conduta";
/** Item de exame laboratorial como a API devolve (itens do laudo importado). */
type ItemExamePainel = {
  nome: string;
  valor: number | string;
  unidade?: string;
  refMin?: number;
  refMax?: number;
};
/** Documento anterior do paciente (metadados do GET da evolução). */
type DocumentoPainel = {
  id: string;
  tipo: string;
  titulo: string;
  medicamento: string | null;
  posologia: string | null;
  cid: string | null;
  controlado: boolean;
  consultaId: string | null;
  medico: string;
  createdAt: string;
  deOutroMedico: boolean;
};
type AnamnesePainel = {
  status: string;
  coleta: Record<string, unknown>;
  documentos: unknown[];
  atualizadaEm?: string;
};

type Estado = {
  evolucao: null | { status: "rascunho" | "concluida"; cid: string | null } & Record<Secao, { texto?: string }>;
  paciente: {
    nome: string;
    idade?: number | null;
    genero?: string | null;
    dataNascimento?: string | null;
    alergias: string[];
    comorbidades: string[];
    peso: string | null;
    altura: string | null;
  };
  anamnese?: AnamnesePainel | null;
  medicoes: { id: string; tipo: string; valor1: number; valor2: number | null; criadoEm: string }[];
  exames: { id: string; titulo: string; dataColeta: string; itens: ItemExamePainel[] }[];
  documentos: DocumentoPainel[];
  medicamentosEmUso: { id: string; nome: string; dose: string | null; controlado: boolean }[];
  pedidosMedicao: { id: string; tipos: string[]; status: string }[];
  historico: ItemHistoricoClinico[];
};

type AbaPainel = Secao | "historico" | "documentos";

const ABAS: { id: AbaPainel; rotulo: string }[] = [
  { id: "conduta", rotulo: "Conduta" },
  { id: "dados", rotulo: "Dados" },
  { id: "triagem", rotulo: "Triagem" },
  { id: "exames", rotulo: "Exames" },
  { id: "documentos", rotulo: "Documentos" },
  { id: "medicamentos", rotulo: "Medicamentos" },
  { id: "historico", rotulo: "Histórico" },
];

/** Os itens chegam como JSON do laudo importado: só vale o que tem nome. */
function itensValidos(bruto: unknown): ItemExamePainel[] {
  if (!Array.isArray(bruto)) return [];
  return bruto.filter(
    (i): i is ItemExamePainel =>
      !!i && typeof i === "object" && typeof (i as { nome?: unknown }).nome === "string",
  );
}

/** Valor numérico fora da faixa de referência (quando a faixa veio). */
function foraDaFaixa(it: ItemExamePainel): boolean {
  if (typeof it.valor !== "number") return false;
  if (typeof it.refMin === "number" && it.valor < it.refMin) return true;
  if (typeof it.refMax === "number" && it.valor > it.refMax) return true;
  return false;
}

const ROTULO_MEDICAO: Record<string, { rotulo: string; unidade: string }> = {
  peso: { rotulo: "Peso", unidade: "kg" },
  altura: { rotulo: "Altura", unidade: "cm" },
  pressao: { rotulo: "Pressão", unidade: "mmHg" },
  pa: { rotulo: "Pressão", unidade: "mmHg" },
};

function nascimentoVisivel(iso: string | null | undefined): string {
  if (!iso) return "Não informada";
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  if (!ano || !mes || !dia || ano.length !== 4) return "Não informada";
  return `${dia}/${mes}/${ano}`;
}

function blocosDaColeta(coleta: unknown): { etapa: string; linhas: { campo: string; texto: string }[] }[] {
  if (!coleta || typeof coleta !== "object" || Array.isArray(coleta)) return [];
  return Object.entries(coleta)
    .map(([etapa, campos]) => {
      const pares =
        campos && typeof campos === "object" && !Array.isArray(campos)
          ? Object.entries(campos as Record<string, unknown>)
          : [["registro", campos] as [string, unknown]];
      const linhas = pares
        .filter(([campo]) => !ehCampoInternoColeta(campo))
        .map(([campo, valor]) => ({ campo, texto: textoValorColeta(valor) }))
        .filter((linha) => linha.texto !== "");
      return { etapa, linhas };
    })
    .filter((bloco) => bloco.linhas.length > 0);
}

function nomesAnexos(bruto: unknown): string[] {
  if (!Array.isArray(bruto)) return [];
  return bruto
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object" && "nome" in item && typeof item.nome === "string") return item.nome.trim();
      return "";
    })
    .filter((nome) => nome.length > 0);
}

function textoMedicao(m: { tipo: string; valor1: number; valor2: number | null }): string {
  const u = ROTULO_MEDICAO[m.tipo]?.unidade ?? "";
  const base = m.valor2 != null ? `${m.valor1}/${m.valor2}` : `${m.valor1}`;
  return u ? `${base} ${u}` : base;
}

const ROTULO_TIPO_DOC: Record<string, string> = {
  receita: "Receita",
  atestado: "Atestado",
  exame: "Exame",
  exame_solicitado: "Exame solicitado",
};

export function PainelEvolucao({
  consultaId,
  aberto,
  onAbrir,
  onFechar,
  onConcluida,
}: {
  consultaId: string;
  aberto: boolean;
  onAbrir: () => void;
  onFechar: () => void;
  onConcluida?: () => void;
}) {
  const base = `/api/medico/consultas/${encodeURIComponent(consultaId)}/evolucao`;
  const [estado, setEstado] = useState<Estado | null>(null);
  const [aba, setAba] = useState<AbaPainel>("conduta");
  const [examesAbertos, setExamesAbertos] = useState<ReadonlySet<string>>(new Set());
  // Documentos completos do store (com conteúdo) para gerar o PDF dos
  // documentos listados pela API — a API da evolução devolve só os
  // metadados; sem o documento completo no store, a linha fica sem botão
  // (nunca um botão que não funciona).
  const { documentos: documentosStore, sessao, consultas } = useBion();
  const pacienteId = consultas.find((c) => c.id === consultaId)?.pacienteId ?? "";
  const [emitirTipo, setEmitirTipo] = useState<TipoEmissao | null>(null);
  const documentoCompletoPorId = useMemo(
    () => new Map(documentosStore.map((d) => [d.id, d])),
    [documentosStore],
  );
  const [textos, setTextos] = useState<Record<Secao, string>>({ dados: "", triagem: "", exames: "", medicamentos: "", conduta: "" });
  const [cid, setCid] = useState("");
  const [salvo, setSalvo] = useState<"ok" | "salvando" | "erro">("ok");
  const [erroCarga, setErroCarga] = useState(false);
  const [concluindo, setConcluindo] = useState(false);
  // Modelos pessoais (item 16): vivem na CONTA do médico. O hook lê o legado
  // do aparelho uma vez, junta com o que já está na conta e sobe.
  const {
    lista: modelos,
    naConta: modelosNaConta,
    substituir: substituirModelos,
  } = useModelosEvolucaoConta(sessao.id);
  const [modeloSel, setModeloSel] = useState("");
  const [salvandoModelo, setSalvandoModelo] = useState(false);
  const [enviandoModelo, setEnviandoModelo] = useState(false);
  const [nomeModelo, setNomeModelo] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // M-06: o flush no fechamento precisa do último valor digitado, não do
  // valor do render em que o efeito foi criado — e só depois da carga, senão
  // mandaria seções vazias por cima do que está no servidor.
  const ultimoRef = useRef({ textos, cid });
  ultimoRef.current = { textos, cid };
  const carregadoRef = useRef(false);
  const concluida = estado?.evolucao?.status === "concluida";
  // Base/modelos escrevem no rascunho: sem a evolução carregada (ou com a
  // carga em erro), o conteúdo local está vazio e aplicar uma fonte
  // mandaria seções vazias por cima do que está no servidor. Travado.
  const podeMexerModelos = !!estado && !erroCarga;
  // Autosave manda as 5 seções: sem a carga concluída, o estado local está
  // vazio e a primeira tecla gravaria seções vazias por cima do servidor.
  // Edição só depois de carregar (e nunca na evolução concluída).
  const podeEditar = !concluida && !!estado && !erroCarga;
  // A folha fica montada o tempo todo (só desliza para fora). O gesto liga
  // quando ela está na tela. Ao fechar, o transform do puxão sai, senão a
  // classe que esconde a folha perde para o estilo inline.
  const painelRef = useRef<HTMLElement>(null);
  useArrastarFechar(painelRef, onFechar, undefined, aberto);
  useEffect(() => {
    const el = painelRef.current;
    if (!el) return;
    if (!aberto) {
      el.style.transition = "none";
      el.style.transform = "";
    } else if (!el.style.transform) {
      el.style.transition = "";
    }
  }, [aberto]);

  const buscar = useCallback(async (): Promise<Estado | null> => {
    const res = await fetch(base, { cache: "no-store" }).catch(() => null);
    return res?.ok ? ((await res.json()) as Estado) : null;
  }, [base]);
  const aplicar = useCallback((j: Estado | null) => {
    if (!j) {
      // M-8: erro de carga é ESTADO VISÍVEL — antes o painel ficava vazio com
      // o botão de concluir ativo, permitindo concluir evolução que não carregou.
      setErroCarga(true);
      return;
    }
    setErroCarga(false);
    carregadoRef.current = true;
    setEstado({ ...j, historico: lerHistoricoClinico(j.historico) });
    if (j.evolucao) {
      setTextos({
        dados: j.evolucao.dados?.texto ?? "",
        triagem: j.evolucao.triagem?.texto ?? "",
        exames: j.evolucao.exames?.texto ?? "",
        medicamentos: j.evolucao.medicamentos?.texto ?? "",
        conduta: j.evolucao.conduta?.texto ?? "",
      });
      setCid(j.evolucao.cid ?? "");
    }
  }, []);
  const carregar = useCallback(() => buscar().then(aplicar), [buscar, aplicar]);

  useEffect(() => {
    if (!aberto) return;
    let vivo = true;
    buscar().then((j) => {
      if (vivo) aplicar(j);
    });
    return () => {
      vivo = false;
    };
  }, [aberto, buscar, aplicar]);

  // Deslizar da borda direita (últimos 24 px) para a esquerda abre o painel.
  useEffect(() => {
    let x0: number | null = null;
    const ini = (e: TouchEvent) => {
      const t = e.touches[0];
      x0 = t && t.clientX > window.innerWidth - 24 ? t.clientX : null;
    };
    const fim = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      if (x0 !== null && t && x0 - t.clientX > 60) onAbrir();
      x0 = null;
    };
    window.addEventListener("touchstart", ini, { passive: true });
    window.addEventListener("touchend", fim, { passive: true });
    return () => {
      window.removeEventListener("touchstart", ini);
      window.removeEventListener("touchend", fim);
    };
  }, [onAbrir]);

  const salvar = useCallback(
    async (t: Record<Secao, string>, c: string): Promise<boolean> => {
      // Sem carga concluída não há o que comparar: gravar agora mandaria
      // seções vazias por cima do que está no servidor.
      if (!estado || erroCarga) {
        setSalvo("erro");
        return false;
      }
      setSalvo("salvando");
      const corpo = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { texto: v }]));
      const res = await fetch(base, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...corpo, cid: c }),
      }).catch(() => null);
      const ok = res?.ok === true;
      setSalvo(ok ? "ok" : "erro");
      return ok;
    },
    [base, estado, erroCarga],
  );

  // M-06: fechar a tela cancelava o timer do autosave e a última edição (até
  // 1,2 s) ficava só no timer morto. Agora o que estava pendente é enviado no
  // fechamento (keepalive: o navegador termina o PUT mesmo saindo da página).
  useEffect(() => {
    return () => {
      if (!timer.current) return;
      clearTimeout(timer.current);
      timer.current = null;
      // Sem carga concluída, o estado local está vazio: enviar apagaria o
      // que está no servidor.
      if (!carregadoRef.current) return;
      const { textos: t, cid: c } = ultimoRef.current;
      const corpo = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { texto: v }]));
      void fetch(base, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...corpo, cid: c }),
        keepalive: true,
      }).catch(() => {});
    };
  }, [base]);

  const editar = (s: Secao, v: string) => {
    if (!podeEditar) return;
    const novo = { ...textos, [s]: v };
    setTextos(novo);
    // O cabeçalho dizia "Rascunho salvo" durante a janela do autosave.
    setSalvo("salvando");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void salvar(novo, cid), 1200);
  };

  // Ditado por voz na seção aberta: o trecho entra no FIM do texto da
  // seção (anexa, nunca substitui) e segue o mesmo autosave da digitação.
  const anexarDitado = (trecho: string) => {
    if (aba !== "conduta") return;
    const atual = textos.conduta;
    editar("conduta", atual + (atual && !/\s$/.test(atual) ? " " : "") + trecho);
  };

  // Exames com itens começam abertos quando a lista é curta (o comum);
  // recarregar o painel (pedido de medição etc.) não mexe na expansão.
  const examesIniciados = useRef(false);
  useEffect(() => {
    if (!estado || examesIniciados.current) return;
    examesIniciados.current = true;
    if (estado.exames.length <= 5) {
      setExamesAbertos(
        new Set(estado.exames.filter((e) => itensValidos(e.itens).length > 0).map((e) => e.id)),
      );
    }
  }, [estado]);

  const alternarExame = (id: string) => {
    setExamesAbertos((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  };

  const baixarDocumento = (id: string) => {
    const completo = documentoCompletoPorId.get(id);
    if (!completo) return;
    try {
      gerarDocumentoPDF(completo);
      toast.success("PDF baixado", { description: completo.titulo });
    } catch {
      toast.error("Não foi possível gerar o PDF.");
    }
  };
  const editarCid = (v: string) => {
    if (!podeEditar) return;
    setCid(v);
    setSalvo("salvando");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void salvar(textos, v), 1200);
  };

  // ── Reaproveitamento (item 16): base de atendimento anterior + modelos ──
  // Aplicar conteúdo (base ou modelo) usa o MESMO autosave da digitação:
  // atualiza o estado e agenda o salvar em 1,2 s. Nada é concluído.
  const aplicarConteudo = (t: Record<Secao, string>, c: string) => {
    setTextos(t);
    setCid(c);
    setSalvo("salvando");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void salvar(t, c), 1200);
  };

  const usarBaseHistorico = (h: Estado["historico"][number]) => {
    // Só evolução do PRÓPRIO médico: a de outro médico é somente leitura
    // (e auditada) — nem o botão aparece nesses cartões.
    const fonte = fonteDoHistorico(h);
    if (!fonte) return;
    const { resultado, aplicou, sobrescreveu } = mesclarConteudo({ textos, cid }, fonte);
    if (!aplicou) return;
    if (
      sobrescreveu &&
      !window.confirm(
        `A evolução atual já tem conduta e/ou CID digitados. Usar o atendimento de ${new Date(h.dataInicio).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} como base vai SUBSTITUIR esses trechos pelo texto daquela consulta. As demais seções não mudam e nada é concluído. Continuar?`,
      )
    ) {
      return;
    }
    aplicarConteudo(resultado.textos, resultado.cid);
    setAba("conduta");
    toast.success("Base aplicada ao rascunho", { description: "Conduta e CID copiados — revise e ajuste antes de concluir." });
  };

  const aplicarModeloSelecionado = () => {
    const m = modelos.find((x) => x.id === modeloSel);
    if (!m) return;
    const { resultado, aplicou, sobrescreveu } = mesclarConteudo(
      { textos, cid },
      { textos: m.textos, cid: m.cid },
    );
    if (!aplicou) {
      toast.error("Este modelo está vazio", { description: "Nada foi aplicado." });
      return;
    }
    if (
      sobrescreveu &&
      !window.confirm(
        `A evolução atual já tem trechos que o modelo "${m.nome}" vai substituir (os trechos preenchidos dele). As demais seções não mudam e nada é concluído. Continuar?`,
      )
    ) {
      return;
    }
    aplicarConteudo(resultado.textos, resultado.cid);
    toast.success(`Modelo "${m.nome}" aplicado ao rascunho`);
  };

  const salvarComoModelo = async () => {
    if (!nomeModelo.trim()) {
      toast.error("Dê um nome ao modelo", { description: "Ex.: IVAS — retorno em 7 dias." });
      return;
    }
    if (!temConteudo({ textos, cid })) {
      toast.error("A evolução está vazia", { description: "Escreva algo antes de salvar como modelo." });
      return;
    }
    const modelo = novoModelo(nomeModelo, { textos, cid });
    if (!modelo) return;
    if (enviandoModelo) return;
    setEnviandoModelo(true);
    const lista = adicionarModelo(modelos, modelo);
    const salvou = await substituirModelos(lista);
    setEnviandoModelo(false);
    if (!salvou) {
      toast.error("Não foi possível salvar na sua conta", {
        description: "O servidor não confirmou a gravação. Nada foi criado; tente de novo.",
      });
      return;
    }
    setModeloSel(modelo.id);
    setSalvandoModelo(false);
    setNomeModelo("");
    toast.success("Modelo salvo na sua conta", { description: "Abre em qualquer aparelho em que você entrar." });
  };

  const excluirModeloSelecionado = async () => {
    const m = modelos.find((x) => x.id === modeloSel);
    if (!m) return;
    if (!window.confirm(`Excluir o modelo "${m.nome}" da sua conta?`)) return;
    if (enviandoModelo) return;
    setEnviandoModelo(true);
    const lista = removerModelo(modelos, m.id);
    const salvou = await substituirModelos(lista);
    setEnviandoModelo(false);
    if (!salvou) {
      toast.error("Não foi possível excluir da sua conta", {
        description: "O servidor não confirmou. O modelo continua salvo; tente de novo.",
      });
      return;
    }
    setModeloSel("");
    toast.success("Modelo excluído da sua conta");
  };

  const pedirMedicao = async (tipos: string[]) => {
    try {
      const res = await fetch("/api/medico/pedidos-medicao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consultaId, tipos }),
      });
      if (res.ok) {
        toast.success("Pedido enviado ao paciente");
        void carregar();
      } else toast.error("Não foi possível pedir a medição");
    } catch {
      toast.error("Falha de conexão", { description: "O pedido de medição não foi enviado." });
    }
  };
  const cancelarPedido = async (id: string) => {
    try {
      const res = await fetch(`/api/medico/pedidos-medicao?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Pedido cancelado");
        void carregar();
      } else {
        // M-8: antes o cancelamento falhava em silêncio total.
        toast.error("Não foi possível cancelar o pedido");
      }
    } catch {
      toast.error("Falha de conexão", { description: "O cancelamento não foi enviado." });
    }
  };

  const concluir = async () => {
    // M-8: conclusão é IRREVERSÍVEL — exige conteúdo mínimo em conduta e
    // confirmação explícita; desabilita durante o envio (duplo clique gerava
    // segundo POST e 409 confuso).
    if (!textos.conduta.trim()) {
      toast.error("Preencha a conduta antes de concluir", { description: "A conduta é obrigatória para encerrar a evolução." });
      setAba("conduta");
      return;
    }
    // Ato único: o POST de concluir a evolução conclui também a consulta
    // na mesma transação do servidor — NÃO há segundo POST para concluir
    // a consulta, e um erro aqui significa que nenhum dos dois concluiu
    // (nunca "evolução ok, consulta pendente" nem o inverso).
    if (!window.confirm("Concluir a evolução? A consulta correspondente também será concluída. Depois de concluída, a evolução não pode mais ser editada.")) return;
    setConcluindo(true);
    try {
      if (timer.current) clearTimeout(timer.current);
      const salvou = await salvar(textos, cid);
      if (!salvou) {
        // A evolução é concluída a partir do rascunho GRAVADO no servidor:
        // seguir com o PUT falho congelaria a versão anterior, sem volta.
        toast.error("A evolução não foi salva", { description: "Nada foi concluído. Verifique a conexão e tente de novo." });
        return;
      }
      const res = await fetch(`${base}/concluir`, { method: "POST" });
      if (res.ok) {
        const j = (await res.json().catch(() => ({}))) as { consultaConcluidaAgora?: boolean; consulta?: { status?: string } | null };
        if (j.consultaConcluidaAgora) {
          toast.success("Evolução e consulta concluídas");
        } else if (j.consulta?.status === "concluida") {
          toast.success("Evolução concluída", { description: "A consulta já estava concluída." });
        } else {
          toast.success("Evolução concluída");
        }
        await carregar();
        onConcluida?.();
      } else {
        const j = (await res.json().catch(() => ({}))) as { erro?: string; mensagem?: string };
        toast.error(j.mensagem ?? j.erro ?? "Não foi possível concluir a evolução");
      }
    } catch {
      toast.error("Falha de conexão", { description: "A evolução não foi concluída." });
    } finally {
      setConcluindo(false);
    }
  };

  return (
    <>
      {!aberto ? (
        // Botão com RÓTULO VISÍVEL: antes era só um ícone na borda, sem
        // texto — nada na tela dizia que ali ficava a evolução, e só quem
        // conhecia o gesto de borda a encontrava.
        <button
          type="button"
          onClick={onAbrir}
          className="fixed right-0 top-1/2 -translate-y-1/2 z-40 rounded-l-2xl bg-primary text-primary-foreground px-2 py-4 shadow-lg flex flex-col items-center gap-1"
          aria-label="Abrir evolução"
        >
          <ClipboardList className="w-5 h-5" />
          <span className="text-[11px] font-bold leading-none">Evolução</span>
        </button>
      ) : null}
      <aside
        ref={painelRef}
        className={`bms-evo ${poppins.variable} bms-ficha fixed inset-x-0 bottom-0 z-[60] w-full rounded-t-3xl border-t shadow-2xl transition-transform duration-300 lg:inset-y-0 lg:left-auto lg:right-0 lg:max-w-md lg:rounded-none lg:border-l lg:border-t-0 ${aberto ? "translate-y-0 lg:translate-x-0" : "pointer-events-none translate-y-full lg:translate-y-0 lg:translate-x-full"}`}
        data-emitindo={emitirTipo ? "true" : undefined}
        aria-hidden={!aberto || !!emitirTipo}
        inert={!aberto || !!emitirTipo}
        aria-label="Evolução"
      >
        <div data-arrastar className="touch-none px-5 pt-3 lg:hidden">
          <div className="mx-auto h-1.5 w-12 shrink-0 rounded-full bg-black/15 dark:bg-white/25" aria-hidden />
        </div>
        <header data-arrastar className="flex touch-none items-start justify-between gap-3 px-5 pb-3 pt-3">
          <div className="min-w-0">
            <h2 className="bms-evo-titulo">Evolução</h2>
            <p className="mt-0.5 text-sm text-bion-ink/75 dark:text-bion-paper/75">
              {estado?.paciente.nome ?? "Paciente"}
              {" · "}
              {concluida ? "Concluída" : erroCarga ? "Não carregou" : salvo === "salvando" ? "Salvando…" : salvo === "erro" ? "Não salvou" : "Rascunho salvo"}
              {salvo === "erro" && !concluida ? (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={() => {
                      if (timer.current) clearTimeout(timer.current);
                      void salvar(textos, cid);
                    }}
                    className="underline font-bold"
                  >
                    Tentar de novo
                  </button>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar evolução"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-bion-ink/8 dark:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </header>
        <nav className="bms-ficha-abas bms-evo-abas" role="tablist" aria-label="Seções da evolução">
          {ABAS.map((a) => (
            <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} onClick={() => setAba(a.id)}
              className="bms-ficha-aba">
              {a.rotulo}
            </button>
          ))}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3 text-sm">
          {estado && aba === "dados" ? (
            <div className="bms-ficha-cartao space-y-2">
              <h2 className="bms-ficha-titulo">Dados do paciente</h2>
              <div>Idade: {typeof estado.paciente.idade === "number" && estado.paciente.idade > 0 ? `${estado.paciente.idade} anos` : "—"}</div>
              <div>Nascimento: {nascimentoVisivel(estado.paciente.dataNascimento)}</div>
              <div>Gênero: {estado.paciente.genero?.trim() || "—"}</div>
              <div>Peso: {formatarPeso(estado.paciente.peso) || "—"} · Altura: {formatarAltura(estado.paciente.altura) || "—"}</div>
              <div>Alergias: {estado.paciente.alergias.join(", ") || "nenhuma"}</div>
              <div>Comorbidades: {estado.paciente.comorbidades.join(", ") || "nenhuma"}</div>
              {textos.dados.trim() ? <p className="bms-ficha-nota">Anotação salva: {textos.dados}</p> : null}
              {/* Medições COM data e unidade: a linha corrida antiga
                  ("peso 80 · pressao 120/80") não dizia quando foi
                  medido — valor sem data não orienta conduta. */}
              <div className="space-y-1">
                <div className="text-xs font-bold uppercase tracking-wide opacity-70">Últimas medições</div>
                {estado.medicoes.slice(0, 8).map((m) => (
                  <div key={m.id} className="flex items-baseline justify-between gap-2 text-xs">
                    <span>
                      {ROTULO_MEDICAO[m.tipo]?.rotulo ?? m.tipo}{" "}
                      <span className="opacity-75">
                        {new Date(m.criadoEm).toLocaleString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </span>
                    <span className="font-semibold">{textoMedicao(m)}</span>
                  </div>
                ))}
                {estado.medicoes.length === 0 ? (
                  <div className="text-xs opacity-70">Nenhuma medição registrada.</div>
                ) : null}
              </div>
              {!concluida ? (
                <div className="flex flex-wrap gap-2">
                  {[["peso"], ["altura"], ["pressao"], ["peso", "altura", "pressao"]].map((t) => (
                    <button key={t.join()} type="button" onClick={() => void pedirMedicao(t)} className="px-3 py-1 rounded-full border flex items-center gap-1">
                      <Ruler className="w-3 h-3" /> Pedir {t.length > 1 ? "todas" : t[0] === "pressao" ? "pressão" : t[0]}
                    </button>
                  ))}
                </div>
              ) : null}
              {estado.pedidosMedicao.filter((p) => p.status === "pendente").map((p) => (
                <div key={p.id} className="flex items-center justify-between text-xs bg-muted rounded-xl px-3 py-2">
                  <span>Aguardando paciente: {p.tipos.map((t) => ROTULO_MEDICAO[t]?.rotulo ?? t).join(", ")}</span>
                  {!concluida ? <button type="button" onClick={() => void cancelarPedido(p.id)} className="underline">cancelar</button> : null}
                </div>
              ))}
            </div>
          ) : null}
          {estado && aba === "triagem" ? (
            <div className="bms-ficha-cartao space-y-3">
              <h2 className="bms-ficha-titulo">O que o paciente respondeu</h2>
              {estado.anamnese ? (
                <p className="bms-ficha-nota">{estado.anamnese.status === "concluida" ? "Triagem concluída" : "Triagem em andamento"}</p>
              ) : (
                <p className="bms-ficha-nota">Esta consulta ainda não tem triagem.</p>
              )}
              {nomesAnexos(estado.anamnese?.documentos).map((nome) => (
                <p key={nome} className="text-sm font-semibold">{nome}</p>
              ))}
              {blocosDaColeta(estado.anamnese?.coleta).map((bloco) => (
                <section key={bloco.etapa}>
                  <h3 className="bms-ficha-rotulo">{ROTULOS_ANAMNESE[bloco.etapa] ?? bloco.etapa}</h3>
                  <dl className="mt-1 space-y-0.5">
                    {bloco.linhas.map((linha) => (
                      <div key={linha.campo}>
                        <dt className="inline opacity-70">{rotuloCampoColeta(linha.campo)}: </dt>
                        <dd className="inline">{linha.texto}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
              {estado.anamnese && blocosDaColeta(estado.anamnese.coleta).length === 0 && nomesAnexos(estado.anamnese.documentos).length === 0 ? (
                <p className="bms-ficha-nota">O paciente ainda não respondeu a triagem desta consulta.</p>
              ) : null}
              {textos.triagem.trim() ? <p className="bms-ficha-nota">Anotação salva: {textos.triagem}</p> : null}
            </div>
          ) : null}
          {estado && aba === "exames" ? (
            <div className="space-y-2">
              {estado.exames.map((e) => {
                const itens = itensValidos(e.itens);
                const aberto = examesAbertos.has(e.id);
                return (
                  <div key={e.id} className="rounded-2xl border p-3">
                    <button
                      type="button"
                      onClick={() => alternarExame(e.id)}
                      aria-expanded={aberto}
                      className="w-full flex items-center justify-between gap-2 text-left"
                    >
                      <span className="text-xs font-semibold">
                        {e.titulo} — {new Date(e.dataColeta).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                      </span>
                      {itens.length > 0 ? (
                        <span className="text-xs opacity-70 flex items-center gap-1 shrink-0">
                          {itens.length} {itens.length === 1 ? "item" : "itens"}
                          {aberto ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </span>
                      ) : null}
                    </button>
                    {/* Os VALORES do laudo: a API sempre os devolveu, a
                        tela é que mostrava só "título — data". Fora da
                        faixa de referência, o valor ganha destaque. */}
                    {aberto && itens.length > 0 ? (
                      <ul className="mt-2 space-y-1 text-xs">
                        {itens.map((it, i) => (
                          <li key={`${it.nome}-${i}`} className="flex items-baseline justify-between gap-2">
                            <span>{it.nome}</span>
                            <span className={foraDaFaixa(it) ? "font-bold text-destructive" : "font-semibold"}>
                              {it.valor}
                              {it.unidade ? ` ${it.unidade}` : ""}
                              {typeof it.refMin === "number" || typeof it.refMax === "number" ? (
                                <span className="opacity-75 font-normal">
                                  {" "}
                                  (ref {it.refMin ?? "—"}–{it.refMax ?? "—"})
                                </span>
                              ) : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
              {estado.exames.length === 0 ? (
                <div className="bms-ficha-cartao">
                  <h2 className="bms-ficha-titulo">Nenhum exame</h2>
                  <p className="bms-ficha-nota">Aqui entram os exames que o paciente já enviou. Para pedir um novo, use Exame aqui embaixo.</p>
                </div>
              ) : null}
              {textos.exames.trim() ? <p className="bms-ficha-nota">Anotação salva: {textos.exames}</p> : null}
            </div>
          ) : null}
          {estado && aba === "documentos" ? (
            <div className="space-y-2">
              {/* Documentos que a API já devolvia e o painel descartava
                  (o tipo Estado nem declarava o campo): receitas,
                  atestados e pedidos anteriores consultáveis DURANTE a
                  consulta, sem sair da sala. */}
              {estado.documentos.map((d) => {
                const completo = documentoCompletoPorId.get(d.id);
                return (
                  <div key={d.id} className="rounded-2xl border p-3 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold">
                        {ROTULO_TIPO_DOC[d.tipo] ?? d.tipo} — {d.titulo}
                      </span>
                      {completo ? (
                        <button
                          type="button"
                          onClick={() => baixarDocumento(d.id)}
                          className="flex items-center gap-1 text-xs font-bold underline shrink-0"
                          aria-label={`Baixar PDF de ${d.titulo}`}
                        >
                          <Download className="w-3.5 h-3.5" /> PDF
                        </button>
                      ) : null}
                    </div>
                    <div className="text-xs opacity-70">
                      {new Date(d.createdAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {d.medico}
                      {d.deOutroMedico ? " (outro médico)" : ""}
                    </div>
                    {d.medicamento ? (
                      <div className="text-xs">
                        {d.medicamento}
                        {d.posologia ? ` — ${d.posologia}` : ""}
                        {d.controlado ? " · controlado" : ""}
                      </div>
                    ) : null}
                    {d.cid ? <div className="text-xs opacity-70">CID {d.cid}</div> : null}
                  </div>
                );
              })}
              {estado.documentos.length === 0 ? (
                <div className="bms-ficha-cartao">
                  <h2 className="bms-ficha-titulo">Nada emitido ainda</h2>
                  <p className="bms-ficha-nota">Aqui aparecem receitas, atestados e exames já entregues a este paciente. Se foi outro médico, o cartão diz isso. Para emitir agora, use os botões abaixo.</p>
                </div>
              ) : null}
            </div>
          ) : null}
          {estado && aba === "medicamentos" ? (
            <ul className="text-xs space-y-1">
              {estado.medicamentosEmUso.map((m) => <li key={m.id}>{m.nome}{m.dose ? ` ${m.dose}` : ""}{m.controlado ? " (controlado)" : ""}</li>)}
              {estado.medicamentosEmUso.length === 0 ? <li className="opacity-70">Nenhum medicamento em uso.</li> : null}
              {textos.medicamentos.trim() ? <li className="bms-ficha-nota">Anotação salva: {textos.medicamentos}</li> : null}
            </ul>
          ) : null}
          {aba === "conduta" ? (
            <div className="bms-ficha-cartao space-y-3">
              <h2 className="bms-ficha-titulo">Conduta desta consulta</h2>
              {!concluida ? (
                <div className="space-y-2">
                  <p className="bms-ficha-nota">Texto pronto: a conduta que você guarda na sua conta para usar de novo. Não é receita, atestado nem exame.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={modeloSel}
                      onChange={(e) => setModeloSel(e.target.value)}
                      className="max-w-[180px] rounded-full border bg-background px-3 py-1.5 text-xs"
                      aria-label="Texto pronto salvo"
                    >
                      <option value="">Nenhum salvo</option>
                      {modelos.map((m) => (
                        <option key={m.id} value={m.id}>{m.nome}</option>
                      ))}
                    </select>
                    <button type="button" onClick={aplicarModeloSelecionado} disabled={!modeloSel || !podeMexerModelos}
                      className="rounded-full border px-3 py-1.5 text-xs font-bold disabled:opacity-50">
                      Usar
                    </button>
                    <button type="button" onClick={() => void excluirModeloSelecionado()} disabled={!modeloSel || enviandoModelo}
                      className="rounded-full border p-1.5 disabled:opacity-50" aria-label="Apagar texto pronto">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setSalvandoModelo((v) => !v)} disabled={!podeMexerModelos}
                      className="rounded-full border px-3 py-1.5 text-xs font-bold disabled:opacity-50">
                      <Bookmark className="mr-1 inline h-3.5 w-3.5" /> Guardar este texto
                    </button>
                  </div>
                  {salvandoModelo ? (
                    <div className="flex items-center gap-2">
                      <input
                        value={nomeModelo}
                        onChange={(e) => setNomeModelo(e.target.value)}
                        maxLength={60}
                        placeholder="Nome, ex.: retorno de rinite"
                        className="flex-1 rounded-full border bg-background px-3 py-1.5 text-xs"
                        aria-label="Nome do texto pronto"
                      />
                      <button type="button" onClick={() => void salvarComoModelo()} disabled={enviandoModelo}
                        className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50">
                        {enviandoModelo ? "Salvando…" : "Salvar"}
                      </button>
                      <button type="button" onClick={() => { setSalvandoModelo(false); setNomeModelo(""); }}
                        className="rounded-full border px-3 py-1.5 text-xs">
                        Cancelar
                      </button>
                    </div>
                  ) : null}
                  {modelosNaConta ? null : (
                    <p className="bms-ficha-nota">Sem conexão com a conta agora: o que você guardar pode não subir.</p>
                  )}
                </div>
              ) : null}
              {podeEditar ? (
                <div className="flex justify-end">
                  <BotaoDitado onTexto={anexarDitado} rotuloParado="Ditar" />
                </div>
              ) : null}
              <textarea
                value={textos.conduta}
                onChange={(e) => editar("conduta", e.target.value)}
                readOnly={!podeEditar}
                rows={8}
                maxLength={8000}
                placeholder="Anotações de conduta"
                className="w-full rounded-2xl border bg-background p-3"
              />
              <CampoCidBusca valor={cid} onChange={editarCid} readOnly={!podeEditar} maxLength={20}
                placeholder="CID-10 — digite o código ou o diagnóstico" ariaLabel="CID-10"
                className="w-full rounded-2xl border bg-background p-3" />
            </div>
          ) : null}
          {estado && aba === "historico" ? (
            <div className="space-y-2">
              <AvisoConsentimentoHistorico />
              {estado.historico.map((h) => (
                <CartaoHistoricoClinico
                  key={h.consultaId}
                  item={h}
                  acao={
                    /* Reutilizar o PRÓPRIO atendimento anterior como ponto
                       de partida: copia conduta + CID. Cartão de outro
                       médico NÃO ganha o botão — aquele histórico é
                       somente leitura. */
                    podeEditar && !h.deOutroMedico && fonteDoHistorico(h) ? (
                      <button
                        type="button"
                        onClick={() => usarBaseHistorico(h)}
                        className="mt-2 px-3 py-1 rounded-full border text-xs font-bold"
                      >
                        Usar conduta e CID como base
                      </button>
                    ) : null
                  }
                />
              ))}
              {estado.historico.length === 0 ? <div className="text-xs opacity-70">Sem outras consultas.</div> : null}
            </div>
          ) : null}
        </div>
        {!concluida ? (
          <footer className="p-4 border-t">
            {erroCarga ? (
              <p className="text-xs text-center opacity-70 mb-2">
                A evolução não carregou —{" "}
                <button type="button" onClick={() => void carregar()} className="underline font-bold">
                  tentar carregar de novo
                </button>{" "}
                antes de concluir.
              </p>
            ) : null}
            <div className="grid grid-cols-4 gap-1 p-1 mb-3 rounded-2xl bg-black/5 dark:bg-white/10" role="group" aria-label="Emitir para o paciente">
              {([
                ["receita", "Receita"],
                ["atestado", "Atestado"],
                ["exame_solicitado", "Exame"],
                ["arquivo", "Arquivo"],
              ] as const).map(([id, rotulo]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (!pacienteId) {
                      toast.error("Não achei o paciente desta consulta.");
                      return;
                    }
                    setEmitirTipo(id);
                  }}
                  className="rounded-xl py-2 text-xs font-semibold"
                >
                  {rotulo}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => void concluir()} disabled={concluindo || erroCarga}
              className="w-full rounded-full bg-primary text-primary-foreground py-3 font-bold flex items-center justify-center gap-2 disabled:opacity-50">
              <Check className="w-4 h-4" /> {concluindo ? "Concluindo…" : "Concluir evolução"}
            </button>
          </footer>
        ) : null}
      </aside>
      {emitirTipo && pacienteId ? (
        <EmitirDocumentoSheet
          onFechar={() => setEmitirTipo(null)}
          pacienteId={pacienteId}
          pacienteNome={estado?.paciente.nome ?? "Paciente"}
          consultaId={consultaId}
          inicial={emitirTipo}
          acima
        />
      ) : null}
    </>
  );
}
