"use client";

import { textoNota } from "@/lib/medico-exibicao";
import { ErroBionIa, consultarEstadoIa, perguntarBionIa } from "@/lib/bion-ia-cliente";
import { AVISO_DADOS_PESSOAIS_IA, ehConsentimentoIaPendente } from "@/lib/consentimento-ia";
import React, { useEffect, useRef, useState } from "react";
import { useVoltarFecha } from "./useVoltarFecha";
import { useFocoDialogo } from "./useFocoDialogo";
import { toast } from "sonner";
import {
  ArrowUp,
  BadgeCheck,
  FileUp,
  Send,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  X,
} from "lucide-react";
import { useBion, type AnamneseResumo } from "@/lib/bion-store";
import { AssistenteAgendamento, ResumoAgendamento } from "./consultas/AssistenteAgendamento";
import { AvisoAceiteRegistrado, CaixaAceiteTermosNoFluxo, useAceiteTermosNoFluxo } from "./AceiteTermosNoFluxo";
import { PagamentoReservado } from "./consultas/PagamentoReservado";
import { useAgendamentoPaciente } from "./consultas/useAgendamentoPaciente";
import {
  type Msg,
  type Etapa,
  type AnamneseAtiva,
  type RespostaAnamnese,
  ETAPAS_ANAMNESE,
  JANELA_TRIAGEM_MS,
  triagemDisponivel,
} from "./chat-bion-types";
import { ChatListaMensagens } from "./ChatListaMensagens";
import { ConsentimentoLaudoIA } from "./ConsentimentoLaudoIA";
import { AvisoSemIA, AvisoTriagemSemIA, CardAceiteIA } from "./ConsentimentoIA";
import { CAMPO_CONSENTIMENTO_IA_EXAME, VERSAO_CONSENTIMENTO_IA_EXAME } from "@/lib/consentimento-ia-exame";
import {
  TEXTO_ENVIO_LAUDO,
  deveAbrirWizardAgendamento,
  mostrarAcaoLaudo,
  mostrarCartaoLaudo,
  textoAberturaChat,
  type IntencaoChat,
} from "./chat-bion-intencao";

/** Mesmo formato do fluxo principal (PassoPagamento): "R$ 150,00". */
const fmtBRL = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Prazo das requisições do chat (triagem e laudo). Antes o `fetch` não tinha
 * limite: rota pendurada deixava "Digitando…" para sempre, com o campo travado.
 */
const LIMITE_REQUISICAO_MS = 45_000;

function sinalComPrazo() {
  const ctl = new AbortController();
  let expirou = false;
  const t = setTimeout(() => {
    expirou = true;
    ctl.abort();
  }, LIMITE_REQUISICAO_MS);
  return { signal: ctl.signal, expirou: () => expirou, terminar: () => clearTimeout(t) };
}

/**
 * BION IA do app do paciente — conversa livre (LLM real) + ações estruturadas:
 *  - Agendar consulta: wizard com PAGAMENTO; o pagamento CONFIRMA a consulta
 *    no agenda e a BION IA conduz a TRIAGEM (anamnese) em storytelling —
 *    disponível logo após a confirmação ATÉ 5 MINUTOS ANTES do horário;
 *  - Durante a triagem a IA pergunta por documentos/exames → caixa de upload
 *    → leitura pela IA (laudos laboratoriais são processados e extraídos);
 *  - Enviar laudo avulso: PDF/foto lido com verificação de segurança do nome.
 */


/**
 * Mantém o compositor acima do teclado no mobile (visualViewport).
 * Depende de `aberto`: o componente devolve `null` enquanto fechado, então o
 * ref só aponta para o elemento depois que o chat abre. Sem isso o efeito
 * rodava uma vez com o ref nulo e o campo ficava atrás do teclado.
 */
function useAcimaDoTeclado(ref: React.RefObject<HTMLElement | null>, aberto: boolean) {
  useEffect(() => {
    if (!aberto) return;
    const el = ref.current;
    if (!el || !window.visualViewport) return;
    const vv = window.visualViewport;
    const ajustar = () => {
      const altura = vv.height;
      const offset = Math.max(0, window.innerHeight - vv.offsetTop - altura);
      el.style.paddingBottom = offset > 0 ? `${offset}px` : "";
    };
    ajustar();
    vv.addEventListener("resize", ajustar);
    vv.addEventListener("scroll", ajustar);
    return () => {
      vv.removeEventListener("resize", ajustar);
      vv.removeEventListener("scroll", ajustar);
      el.style.paddingBottom = "";
    };
  }, [ref, aberto]);
}

export function ChatBion({
  aberto,
  onFechar,
  aoEnviarExame,
  aoAbrirTriagem,
  intencao,
  onAbrirAgenda,
}: {
  aberto: boolean;
  onFechar: () => void;
  aoEnviarExame?: () => void;
  aoAbrirTriagem?: (info: { consultaId: string; medico: string; especialidade: string; quando: string }) => void;
  /** "laudo" = aberto por "Enviar novo laudo": entra direto no envio, sem a saudação genérica. */
  intencao?: IntencaoChat;
  /** Atalho do assistente para a agenda própria do paciente (mesma lógica de agendamento). */
  onAbrirAgenda?: (inicio: { especialidade?: string | null; medico?: string | null }) => void;
}) {
  const modoLaudo = intencao === "laudo";
  const {
    sessao,
    consultas,
    anamneses,
    aplicarEstadoFresco,
    aplicarDelta,
    concluirAnamnese,
    pularAnamnese,
    registrarDocAnamnese,
  } = useBion();

  const [mensagens, setMensagens] = useState<Msg[]>([]);
  const [segundosEspera, setSegundosEspera] = useState(0);
  const [ultimaFalha, setUltimaFalha] = useState<string | null>(null);
  const [entrada, setEntrada] = useState("");
  const [pensando, setPensando] = useState(false);
  // Agendamento: fonte única compartilhada com a tela de agenda (useAgendamentoPaciente).
  const {
    etapa,
    setEtapa,
    escolha,
    setEscolha,
    pagando,
    pagamentoConsultaId,
    setPagamentoConsultaId,
    stripeAtivo,
    medicosAtivos,
    agenda: agendaChat,
    pagarEAgendar: pagarEAgendarCompartilhado,
  } = useAgendamentoPaciente();
  // Aceite dos termos atualizados no resumo do agendamento (proativo + recusa do servidor).
  const aceiteTermos = useAceiteTermosNoFluxo(etapa === "confirmar");
  const [anamneseAtiva, setAnamneseAtiva] = useState<AnamneseAtiva | null>(null);
  const [enviandoLaudo, setEnviandoLaudo] = useState(false);
  // Laudo escolhido aguardando o aceite do aviso de envio à DeepSeek (LGPD).
  const [laudoPendente, setLaudoPendente] = useState<File | null>(null);
  // Novo aceite da IA (DeepSeek) pendente: o que repetir depois do aceite.
  const [aceiteIaPendente, setAceiteIaPendente] = useState<{ texto?: string; arquivo?: File } | null>(null);
  // Trava do aceite (DeepSeek): null = verificando; false = card de aceite no
  // topo e entrada bloqueada; true = liberado. O servidor também recusa (403).
  const [iaLiberada, setIaLiberada] = useState<boolean | null>(null);
  // A IA é opcional: a paciente escolheu "Usar o app sem a IA" (só nesta
  // conversa; o consentimento continua não dado e pode ser ativado depois).
  const [iaRecusada, setIaRecusada] = useState(false);
  // G-06: falha de rede ao checar o aceite não é "não aceitou" — sem isto,
  // quem já tinha aceito via o card de aceite e o campo travado sem saída.
  const [aceiteIndisponivel, setAceiteIndisponivel] = useState(false);
  // G-05: trava de duplo toque no "Concordo e enviar" do laudo (state atrasa
  // um render; a ref fecha a corrida do toque duplo).
  const enviandoLaudoRef = useRef(false);
  // Triagem no chat sem a IA (servidor mandou semIa): aviso + card sob demanda.
  const [triagemSemIa, setTriagemSemIa] = useState(false);
  const [cardTriagemIa, setCardTriagemIa] = useState(false);
  // Card "Agendar consulta" sugerido pela IA (ex.: depois de um sintoma).
  const [ofertaAgendar, setOfertaAgendar] = useState<{ especialidade: string | null; medicoId?: string | null; medico?: string | null } | null>(null);
  // M22: selo do cabeçalho reflete o estado real — vira "pausada" quando o
  // servidor responde bion_ia_pausada e volta a "online" no próximo sucesso.
  const [iaPausada, setIaPausada] = useState(false);
  const inputArquivoRef = useRef<HTMLInputElement>(null);
  const fimRef = useRef<HTMLDivElement>(null);
  const histAnamneseRef = useRef<{ remetente: "usuario" | "ia"; texto: string }[]>([]);

  // Triagens em andamento de consultas confirmadas dentro da janela (retomada)
  const anamnesesPendentes = anamneses
    .filter((a) => a.status === "em_andamento")
    .filter((a) => {
      const c = consultas.find((x) => x.id === a.consultaId);
      return c && triagemDisponivel(c);
    });

  useEffect(() => {
    if (aberto && mensagens.length === 0) {
      setMensagens([
        {
          remetente: "ia",
          texto: textoAberturaChat(intencao, sessao.nome.split(" ")[0]),
        },
      ]);
    }
  }, [aberto, mensagens.length, sessao.nome, intencao]);

  useEffect(() => {
    if (!aberto || iaLiberada !== null) return;
    let vivo = true;
    void consultarEstadoIa().then((e) => {
      if (!vivo) return;
      if (e.erro) {
        // G-06: rede/500 não é recusa — mostra "verificar de novo".
        setAceiteIndisponivel(true);
        setIaLiberada(false);
        return;
      }
      setAceiteIndisponivel(false);
      setIaLiberada(e.ia && e.termos);
    });
    return () => {
      vivo = false;
    };
  }, [aberto, iaLiberada]);

  useEffect(() => {
    // M-19: "smooth" a cada delta e a cada segundo atropelava as animações.
    // O salto instantâneo acompanha o stream sem brigar com ele.
    fimRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [mensagens, etapa, pensando, anamneseAtiva, segundosEspera]);


  // Se abriu com intenção de agendar, entra direto no wizard
  useEffect(() => {
    if (aberto && intencao === "agendar" && etapa === null && mensagens.length <= 1) {
      iniciarAgendamento();
    }
  }, [aberto, intencao, etapa, mensagens.length]);

  useEffect(() => {
    if (!pensando) {
      setSegundosEspera(0);
      return;
    }
    const id = setInterval(() => setSegundosEspera((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [pensando]);

  /* ------------------------------ anamnese ------------------------------ */

  const rotuloQuando = (data: string, hora: string) => `${data} às ${hora}`;

  const iniciarAnamnese = async (consultaId: string, info: { medico: string; especialidade: string; quando: string; avisoPrevio?: string }) => {
    setAnamneseAtiva({ consultaId, etapa: "identificacao", ...info });
    histAnamneseRef.current = [];
    setPensando(true);
    if (info.avisoPrevio) {
      setMensagens((m) => [...m, { remetente: "ia", texto: info.avisoPrevio!, tipo: "anamnese" }]);
      histAnamneseRef.current.push({ remetente: "ia", texto: info.avisoPrevio });
    }
    const prazo = sinalComPrazo();
    try {
      const res = await fetch("/api/anamnese", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consultaId, historico: [] }),
        signal: prazo.signal,
      });
      const json = (await res.json()) as RespostaAnamnese;
      if (!res.ok || !json.texto) throw new Error(json.erro ?? "Falha");
      aplicarDelta(json);
      const sufixoPerfil = json.perfilAtualizado?.length && !json.texto.includes("Perfil atualizado")
        ? `\n\n**Perfil atualizado:** ${json.perfilAtualizado.join(", ")}.`
        : "";
      const texto = json.texto + sufixoPerfil;
      setMensagens((m) => [...m, { remetente: "ia", texto, tipo: "anamnese", fonte: json.fonte }]);
      histAnamneseRef.current.push({ remetente: "ia", texto: json.texto });
      setAnamneseAtiva((a) => (a ? { ...a, etapa: json.etapa ?? a.etapa } : a));
      if (typeof json.semIa === "boolean") setTriagemSemIa(json.semIa);
    } catch {
      setMensagens((m) => [
        ...m,
        {
          remetente: "ia",
          texto: prazo.expirou()
            ? "A nuvem demorou demais para responder e eu parei de esperar. Toque em “Continuar triagem” para tentar de novo."
            : "Não consegui iniciar a triagem agora — a conexão com a nuvem falhou. Toque em “Continuar triagem” em instantes.",
          tipo: "erro",
        },
      ]);
      setAnamneseAtiva(null);
    } finally {
      prazo.terminar();
      setPensando(false);
    }
  };

  const retomarAnamnese = (a: AnamneseResumo) => {
    const c = consultas.find((x) => x.id === a.consultaId);
    if (!c) return;
    aoAbrirTriagem?.({
      consultaId: a.consultaId,
      medico: a.medico,
      especialidade: a.especialidade,
      quando: `${c.data} às ${c.hora}`,
    });
    onFechar();
  };

  // A triagem NÃO acontece neste chat — se algo ainda ativar o modo antigo, abre os cards.
  useEffect(() => {
    if (!anamneseAtiva) return;
    aoAbrirTriagem?.({
      consultaId: anamneseAtiva.consultaId,
      medico: anamneseAtiva.medico,
      especialidade: anamneseAtiva.especialidade,
      quando: anamneseAtiva.quando,
    });
    setAnamneseAtiva(null);
    onFechar();
  }, [anamneseAtiva, aoAbrirTriagem, onFechar]);

  const enviarAnamnese = async (textoEntrada: string) => {
    const t = textoEntrada.trim();
    if (!t || pensando || !anamneseAtiva) return;
    const { consultaId } = anamneseAtiva;
    setMensagens((m) => [...m, { remetente: "usuario", texto: t }]);
    histAnamneseRef.current.push({ remetente: "usuario", texto: t });
    setEntrada("");
    setPensando(true);
    const prazo = sinalComPrazo();
    try {
      const res = await fetch("/api/anamnese", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consultaId, mensagem: t, historico: histAnamneseRef.current.slice(-14) }),
        signal: prazo.signal,
      });
      const json = (await res.json()) as RespostaAnamnese;
      if (!res.ok || !json.texto) throw new Error(json.erro ?? "Falha");
      aplicarDelta(json);
      const sufixoPerfil = json.perfilAtualizado?.length && !json.texto.includes("Perfil atualizado")
        ? `\n\n**Perfil atualizado:** ${json.perfilAtualizado.join(", ")}.`
        : "";
      const texto = json.texto + sufixoPerfil;
      setMensagens((m) => [...m, { remetente: "ia", texto, tipo: "anamnese", fonte: json.fonte }]);
      histAnamneseRef.current.push({ remetente: "ia", texto: json.texto });
      setAnamneseAtiva((a) => (a ? { ...a, etapa: json.etapa ?? a.etapa } : a));
      if (typeof json.semIa === "boolean") setTriagemSemIa(json.semIa);
    } catch {
      setMensagens((m) => [
        ...m,
        {
          remetente: "ia",
          texto: prazo.expirou()
            ? "A nuvem demorou demais para responder e eu parei de esperar. Envie a resposta de novo."
            : "Não consegui responder agora — a conexão com a nuvem falhou. Tente enviar novamente.",
          tipo: "erro",
        },
      ]);
    } finally {
      prazo.terminar();
      setPensando(false);
    }
  };

  const concluirAnamneseAgora = async () => {
    if (!anamneseAtiva || pensando) return;
    setPensando(true);
    const { consultaId, medico, especialidade, quando } = anamneseAtiva;
    try {
      const okFeito = await concluirAnamnese(consultaId);
      if (!okFeito) throw new Error("falha");
      setMensagens((m) => [
        ...m,
        {
          remetente: "ia",
          texto: `Tudo pronto! Sua triagem foi enviada para ${medico}. Te vejo na consulta de **${especialidade}** (${quando}) — cuide-se!`,
          tipo: "sucesso-agendamento",
        },
      ]);
      histAnamneseRef.current = [];
      setAnamneseAtiva(null);
      toast.success("Triagem concluída e enviada ao médico.");
    } catch {
      setMensagens((m) => [
        ...m,
        { remetente: "ia", texto: "Não consegui concluir agora por um problema de conexão. Tente novamente em instantes.", tipo: "erro" },
      ]);
    } finally {
      setPensando(false);
    }
  };

  const pularAnamneseAgora = async (consultaId?: string) => {
    const id = consultaId || anamneseAtiva?.consultaId;
    if (!id || pensando) return;
    setPensando(true);
    try {
      const okFeito = await pularAnamnese(id);
      if (!okFeito) throw new Error("falha");
      setMensagens((m) => [
        ...m,
        {
          remetente: "ia",
          texto: "Tudo bem — a triagem é **opcional**. Sua consulta segue confirmada. Se quiser fazer a triagem depois (até 5 minutos antes do horário), é só tocar em **Continuar triagem**.",
          tipo: "sucesso-agendamento",
        },
      ]);
      histAnamneseRef.current = [];
      setAnamneseAtiva(null);
      toast.message("Triagem dispensada — consulta mantida.");
    } catch {
      setMensagens((m) => [
        ...m,
        { remetente: "ia", texto: "Não consegui registrar agora. Tente novamente em instantes.", tipo: "erro" },
      ]);
    } finally {
      setPensando(false);
    }
  };

  /* ------------------------ laudo / documentos --------------------------- */

  const iniciarExame = () => {
    setMensagens((m) => [
      ...m,
      { remetente: "usuario", texto: "Quero enviar um laudo de exame" },
      { remetente: "ia", texto: "Envie o **PDF ou uma foto do laudo**. Por segurança, eu verifico o nome completo no documento antes de atualizar seus resultados — o nome precisa ser igual ao da sua conta." },
    ]);
    inputArquivoRef.current?.click();
  };

  const anexarDocumentoAnamnese = () => {
    setMensagens((m) => [
      ...m,
      { remetente: "ia", texto: "Ótimo! Anexe o **exame ou documento** (PDF ou foto). Eu leio, confiro seu nome e deixo disponível para o médico na sua anamnese — se for laudo laboratorial, os resultados já entram na sua linha do tempo de exames." },
    ]);
    inputArquivoRef.current?.click();
  };

  const aoEscolherArquivo = async (arquivo: File) => {
    // G-05: toque duplo no "Concordo e enviar" mandava dois POSTs (e duas
    // bolhas) — a ref fecha a corrida antes do setState.
    if (enviandoLaudoRef.current) return;
    enviandoLaudoRef.current = true;
    const emAnamnese = Boolean(anamneseAtiva);
    setEnviandoLaudo(true);
    setMensagens((m) => [...m, { remetente: "usuario", texto: `[Documento anexado] ${arquivo.name}` }]);
    const prazo = sinalComPrazo();
    try {
      const form = new FormData();
      form.append("arquivo", arquivo);
      form.append(CAMPO_CONSENTIMENTO_IA_EXAME, VERSAO_CONSENTIMENTO_IA_EXAME);
      const res = await fetch("/api/bion-ia/exame", { method: "POST", body: form, signal: prazo.signal });
      const json = (await res.json()) as {
        codigo?: string;
        ok?: boolean;
        mensagem?: string;
        erro?: string;
        nomeVerificado?: string;
        examesSalvos?: { titulo: string; itens: { nome: string; valor: number; unidade?: string }[] }[];
        leituraFalhou?: boolean;
        dados?: unknown;
      };
      if (res.status === 503 && json.erro === "bion_ia_pausada") {
        // Pausa da BION IA (opt-in, BION_IA_PAUSADA=true): o laudo não é enviado à IA.
        setIaPausada(true);
        setMensagens((m) => [...m, { remetente: "ia", texto: json.mensagem || "A BION IA volta em breve." }]);
        return;
      }

      if (ehConsentimentoIaPendente(res.status, json)) {
        // Nada foi enviado à IA: mostra o card de aceite e reenvia o laudo depois.
        // G-05: a bolha "[Documento anexado]" sai agora e volta só no reenvio —
        // antes ela ficava e o aceite criava uma segunda bolha do mesmo arquivo.
        setMensagens((m) => m.slice(0, -1));
        setAceiteIaPendente({ arquivo });
        setIaLiberada(false);
        return;
      }
      if (json.ok) setIaPausada(false);
      if (json.ok && json.dados) aplicarEstadoFresco(json.dados);
      if (json.ok && json.examesSalvos?.length) {
        const resumo = json.examesSalvos
          .map((e) => `• **${e.titulo}** — ${e.itens.slice(0, 4).map((i) => `${i.nome} ${i.valor}${i.unidade ?? ""}`).join(", ")}${e.itens.length > 4 ? "…" : ""}`)
          .join("\n");
        setMensagens((m) => [
          ...m,
          { remetente: "ia", texto: `Lendo o laudo de ${json.nomeVerificado}…\n\n${resumo}\n\n${json.examesSalvos!.length} grupo(s) de resultados atualizados na sua linha do tempo de exames.`, tipo: "sucesso-exame" },
        ]);
        if (emAnamnese && anamneseAtiva) {
          registrarDocAnamnese(anamneseAtiva.consultaId, {
            nome: arquivo.name,
            tipo: "exame laboratorial",
            exameImportado: true,
            resumo: json.examesSalvos.map((e) => e.titulo).join(", ").slice(0, 300),
          });
          await enviarAnamnese("Pronto, enviei o documento com os resultados.");
        }
        toast.success("Exame importado pela BION IA.");
        aoEnviarExame?.();
      } else if (json.ok) {
        // Documento lido, mas sem resultados laboratoriais — ainda vale como documento da anamnese
        if (emAnamnese && anamneseAtiva) {
          registrarDocAnamnese(anamneseAtiva.consultaId, {
            nome: arquivo.name,
            tipo: "documento",
            exameImportado: false,
          });
          setMensagens((m) => [
            ...m,
            {
              remetente: "ia",
              texto: json.leituraFalhou
                ? (json.mensagem ?? "Não consegui ler os resultados. O arquivo original continua em Exames.")
                : `${json.mensagem ?? "Documento recebido."}\n\nRegistrei o documento na sua anamnese — o médico terá acesso na consulta.`,
              tipo: json.leituraFalhou ? undefined : "sucesso-exame",
            },
          ]);
          await enviarAnamnese("Pronto, enviei o documento.");
        } else {
          setMensagens((m) => [...m, { remetente: "ia", texto: json.mensagem ?? "Documento recebido.", tipo: json.leituraFalhou ? undefined : "sucesso-exame" }]);
        }
        aoEnviarExame?.();
      } else {
        setMensagens((m) => [
          ...m,
          { remetente: "ia", texto: json.mensagem ?? json.erro ?? "Não foi possível ler o documento agora. Tente novamente.", tipo: "erro" },
        ]);
      }
    } catch {
      setMensagens((m) => [
        ...m,
        {
          remetente: "ia",
          texto: prazo.expirou()
            ? "A leitura do laudo demorou demais e eu parei de esperar. Envie o arquivo de novo."
            : "Falha de conexão ao enviar o documento. Tente novamente.",
          tipo: "erro",
        },
      ]);
    } finally {
      prazo.terminar();
      enviandoLaudoRef.current = false;
      setEnviandoLaudo(false);
      if (inputArquivoRef.current) inputArquivoRef.current.value = "";
    }
  };

  /* ------------------------------ agendamento ---------------------------- */

  const enviar = async (texto: string, repetir = false) => {
    const t = texto.trim();
    if (!t || pensando) return;
    // M-20: ao repetir, a bolha de erro anterior sai e o texto do paciente não
    // é anexado de novo (antes "Tentar de novo" duplicava a pergunta dele).
    const repetindo = repetir && mensagens[mensagens.length - 1]?.tipo === "erro";
    const base = repetir
      ? repetindo
        ? mensagens.slice(0, -1)
        : [...mensagens]
      : [...mensagens, { remetente: "usuario" as const, texto: t }];
    const historico = [...base];
    setMensagens(base);
    setEntrada("");
    setPensando(true);
    setUltimaFalha(null);
    setOfertaAgendar(null);
    setSegundosEspera(0);
    // Stream: a fala da IA aparece conforme chega (raciocínio nunca vem do servidor).
    let emStream = false;
    const mostrarParcial = (parcial: string) => {
      setMensagens((m) => {
        if (!emStream) {
          emStream = true;
          return [...m, { remetente: "ia", texto: parcial }];
        }
        const copia = m.slice();
        copia[copia.length - 1] = { ...copia[copia.length - 1], texto: parcial };
        return copia;
      });
    };
    // Raciocínio em campo próprio da MESMA bolha (nunca no texto).
    const mostrarRaciocinio = (raciocinio: string) => {
      setMensagens((m) => {
        if (!emStream) {
          emStream = true;
          return [...m, { remetente: "ia", texto: "", raciocinio }];
        }
        const copia = m.slice();
        copia[copia.length - 1] = { ...copia[copia.length - 1], raciocinio };
        return copia;
      });
    };
    try {
      const r = await perguntarBionIa(
        // M21: a pergunta atual NUNCA pode ficar fora do payload. O filtro
        // antigo (texto < 500) a excluía em silêncio — ex.: um laudo colado —
        // e a IA respondia a partir de mensagens antigas. Agora valem as
        // últimas 12 mensagens e textos longos são TRUNCADOS no teto que a
        // rota já usa ao montar o prompt (4000), sem descarte silencioso.
        historico
          .slice(-12)
          .map((m) => ({
            remetente: m.remetente === "usuario" ? ("usuario" as const) : ("ia" as const),
            texto: m.texto.replace(/\*\*/g, "").slice(0, 4000),
          })),
        { onDelta: mostrarParcial, onRaciocinio: mostrarRaciocinio },
      );
      setIaPausada(false);
      if (r.acao?.tipo === "agendar")
        setOfertaAgendar({ especialidade: r.acao.especialidade, medicoId: r.acao.medicoId ?? null, medico: r.acao.medico ?? null });
      setMensagens((m) => {
        const final = {
          remetente: "ia" as const,
          texto: r.texto,
          raciocinio: r.raciocinio || undefined,
          fonte: r.fonte ?? undefined,
          modelo: r.modelo ?? undefined,
        };
        if (!emStream) return [...m, final];
        const copia = m.slice();
        copia[copia.length - 1] = { ...copia[copia.length - 1], ...final };
        return copia;
      });
    } catch (e) {
      if (e instanceof ErroBionIa && e.tipo === "pausada") {
        // Pausa da BION IA (opt-in): aviso amigável, sem "Tentar de novo".
        setIaPausada(true);
        setMensagens((m) => [...(emStream ? m.slice(0, -1) : m), { remetente: "ia", texto: e.message }]);
        return;
      }
      if (e instanceof ErroBionIa && e.tipo === "consentimento") {
        // Portão jurídico: nada foi enviado à IA; pede o novo aceite e repete.
        // Nada foi enviado à IA: tira a pergunta da lista, devolve o texto
        // para a caixa e mostra o card de aceite (entrada bloqueada).
        setMensagens((m) => m.slice(0, emStream ? -2 : -1));
        setEntrada(t);
        setIaRecusada(false);
        setIaLiberada(false);
        return;
      }
      const msg = e instanceof Error && e.message
        ? e.message
        : "A BION IA não respondeu agora. Toque em Tentar de novo.";
      setUltimaFalha(t);
      setMensagens((m) => [
        ...(emStream ? m.slice(0, -1) : m),
        { remetente: "ia", texto: msg, tipo: "erro" },
      ]);
    } finally {
      setPensando(false);
    }
  };

  const interpretarIntencao = (texto: string) => {
    // F1: gestão da consulta existente (remarcar/cancelar/que horas é/
    // quanto custa) NÃO abre o wizard — a mensagem vai à IA, que responde
    // com o caminho real (deveAbrirWizardAgendamento dá precedência à
    // gestão; ver chat-bion-intencao.ts).
    if (deveAbrirWizardAgendamento(texto) && etapa === null && !anamneseAtiva) {
      // A pergunta do paciente entra no histórico junto com a fala da IA.
      // Antes só a fala da IA era adicionada e o que a pessoa digitou sumia.
      setMensagens((m) => [
        ...m,
        { remetente: "usuario", texto },
        { remetente: "ia", texto: "Claro! Vou te guiar no agendamento. Escolha a especialidade desejada:" },
      ]);
      setEscolha({});
      setEtapa("especialidade");
      return true;
    }
    return false;
  };

  const enviarComIntencao = (texto: string) => {
    const t = texto.trim();
    if (!t) return;
    if (anamneseAtiva) {
      aoAbrirTriagem?.({
        consultaId: anamneseAtiva.consultaId,
        medico: anamneseAtiva.medico,
        especialidade: anamneseAtiva.especialidade,
        quando: anamneseAtiva.quando,
      });
      onFechar();
      return;
    }
    if (!interpretarIntencao(t)) void enviar(t);
  };

  /** Card da IA: médico disponível da especialidade sugerida. */
  const normalizarEsp = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  // O servidor já trocou o código (M1…) pelo médico: procura por id, depois nome.
  // F3: SEM fallback para medicosAtivos[0] — o card oferecia o primeiro médico
  // ativo de QUALQUER especialidade quando a sugerida não casava com ninguém,
  // e o paciente agendava com quem não era a sugestão sem perceber a troca.
  const medicoOferta = ofertaAgendar
    ? (ofertaAgendar.medicoId ? medicosAtivos.find((m) => m.id === ofertaAgendar.medicoId) : undefined) ??
      (ofertaAgendar.medico ? medicosAtivos.find((m) => m.nome === ofertaAgendar.medico) : undefined) ??
      (ofertaAgendar.especialidade
        ? medicosAtivos.find((m) => normalizarEsp(m.especialidade) === normalizarEsp(ofertaAgendar.especialidade ?? ""))
        : undefined)
    : undefined;
  const agendarComOferta = () => {
    const med = medicoOferta;
    const espSugerida = ofertaAgendar?.especialidade;
    setOfertaAgendar(null);
    if (!med) {
      // Sem médico da especialidade sugerida: card genérico e wizard na
      // etapa de especialidade, dizendo que aquela não está disponível.
      if (espSugerida) {
        setMensagens((m) => [
          ...m,
          { remetente: "usuario", texto: "Quero agendar uma consulta" },
          { remetente: "ia", texto: `No momento não há profissional de ${espSugerida} disponível. Escolha outra especialidade:` },
        ]);
        setEscolha({});
        setEtapa("especialidade");
        return;
      }
      iniciarAgendamento();
      return;
    }
    setEscolha({ especialidade: med.especialidade, medico: med.nome });
    setMensagens((m) => [
      ...m,
      { remetente: "usuario", texto: `Quero agendar com ${med.nome}` },
      { remetente: "ia", texto: `Ótimo — ${med.especialidade} com ${med.nome}. Escolha o dia:` },
    ]);
    setEtapa("dia");
  };

  const iniciarAgendamento = () => {
    // Fecha o teclado para as opções ficarem visíveis
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setMensagens((m) => [...m, { remetente: "usuario", texto: "Quero agendar uma consulta" }, { remetente: "ia", texto: "Perfeito! Escolha a especialidade desejada:" }]);
    setEscolha({});
    setEtapa("especialidade");
  };

  /** Pagamento + criação da consulta (lógica em useAgendamentoPaciente) — o resultado vira mensagem. */
  const pagarEAgendar = async () => {
    const r = await pagarEAgendarCompartilhado("Agendamento pela BION IA — Cartão");
    if (!r) return;
    if (r.tipo === "checkout") {
      setMensagens((m) => [...m, { remetente: "ia", texto: "Reservei o horário por 30 minutos. O cartão abre aqui, nesta tela — nada é cobrado até você concluir. Se o pagamento não for concluído, o horário volta a ficar livre." }]);
      return;
    }
    if (r.tipo === "erro") {
      if (r.termos) {
        // Falta o aceite dos termos: a caixa de aceite aparece junto do resumo,
        // com as escolhas mantidas. Não repete o texto solto na conversa.
        aceiteTermos.marcarPendente();
        return;
      }
      if (r.texto === "Médico não encontrado para o agendamento.") toast.error(r.texto);
      else setMensagens((m) => [...m, { remetente: "ia", texto: r.texto, tipo: "erro" }]);
      return;
    }
    setMensagens((m) => [...m, { remetente: "ia", texto: r.texto, tipo: "sucesso-agendamento" }]);
    aoAbrirTriagem?.({ consultaId: r.consultaId, medico: r.medico, especialidade: r.especialidade, quando: r.quando });
  };

  /* --------------------------- opções do wizard --------------------------- */

  type OpcoesEtapa = {
    titulo: string;
    opcoes: { rotulo: string; valor: string; sub?: string }[];
    escolher: (v: string) => void;
  };

  const opcoesEtapas = (): OpcoesEtapa | null => {
    if (etapa === "especialidade") {
      // F13: sem NENHUM médico ativo, a caixa renderizava vazia, sem texto
      // nem saída. Estado vazio com caminho de volta, como nas outras etapas.
      if (!medicosAtivos.length) {
        return {
          titulo: "Especialidade",
          opcoes: [{ rotulo: "Nenhum profissional disponível no momento", valor: "" }],
          escolher: () => {
            setMensagens((m) => [
              ...m,
              { remetente: "ia", texto: "No momento não há profissionais disponíveis para agendar. Tente de novo mais tarde — ou me pergunte outra coisa." },
            ]);
            setEscolha({});
            setEtapa(null);
          },
        };
      }
      return {
        titulo: "Especialidade",
        opcoes: [...new Set(medicosAtivos.map((m) => m.especialidade))].map((e) => ({ rotulo: e, valor: e })),
        escolher: (v: string) => {
          setEscolha((c) => ({ ...c, especialidade: v, medico: undefined }));
          setMensagens((m) => [...m, { remetente: "usuario", texto: v }, { remetente: "ia", texto: `Ótimo — ${v}. Escolha o profissional:` }]);
          setEtapa("medico");
        },
      };
    }
    if (etapa === "medico") {
      const daEspecialidade = medicosAtivos.filter((m) => m.especialidade === escolha.especialidade);
      // F13 (irmão): especialidade sem profissional (ex.: vinda da oferta da
      // IA) também ganha estado vazio com saída, não a caixa vazia.
      if (!daEspecialidade.length) {
        return {
          titulo: "Profissional",
          opcoes: [{ rotulo: "Nenhum profissional desta especialidade no momento", valor: "" }],
          escolher: () => {
            setMensagens((m) => [...m, { remetente: "ia", texto: "Escolha outra especialidade, por favor:" }]);
            setEscolha({});
            setEtapa("especialidade");
          },
        };
      }
      return {
        titulo: "Profissional",
        opcoes: daEspecialidade
          .map((m) => ({ rotulo: m.nome, valor: m.nome, sub: `${fmtBRL(m.valor)} · ${textoNota(m)}` })),
        escolher: (v: string) => {
          setEscolha((c) => ({ ...c, medico: v }));
          setMensagens((m) => [...m, { remetente: "usuario", texto: v }, { remetente: "ia", texto: `Escolha o dia para a consulta com ${v}:` }]);
          setEtapa("dia");
        },
      };
    }
    if (etapa === "dia") {
      // Só dias com horário livre (agenda do médico, próximos 14 dias — F5).
      if (!agendaChat.length) {
        return {
          titulo: "Dia",
          opcoes: [{ rotulo: "Sem horários livres nos próximos 14 dias", valor: "" }],
          escolher: () => {
            setMensagens((m) => [...m, { remetente: "ia", texto: "Este profissional não tem horários livres nos próximos 14 dias — escolha outro profissional, por favor." }]);
            setEscolha((c) => ({ especialidade: c.especialidade }));
            setEtapa("medico");
          },
        };
      }
      return {
        titulo: "Dia",
        opcoes: agendaChat.map((d) => ({ rotulo: d.rotulo, valor: d.iso, sub: d.sem })),
        escolher: (v: string) => {
          const d = agendaChat.find((x) => x.iso === v);
          if (!d) return;
          setEscolha((c) => ({ ...c, dia: d.rotulo, diaIso: d.iso, hora: undefined }));
          setMensagens((m) => [...m, { remetente: "usuario", texto: d.rotulo }, { remetente: "ia", texto: "Agora escolha o horário:" }]);
          setEtapa("hora");
        },
      };
    }
    if (etapa === "hora") {
      // Horários livres do dia escolhido (já sem passados/ocupados/bloqueados).
      const horarios = agendaChat.find((d) => d.iso === escolha.diaIso)?.horarios ?? [];
      if (!horarios.length) {
        return {
          titulo: "Horário",
          opcoes: [{ rotulo: "Sem horários disponíveis neste dia", valor: "" }],
          escolher: () => {
            setMensagens((m) => [...m, { remetente: "ia", texto: "Esse dia não tem mais horários livres — escolha outro dia, por favor." }]);
            setEscolha((c) => ({ especialidade: c.especialidade, medico: c.medico }));
            setEtapa("dia");
          },
        };
      }
      return {
        titulo: "Horário",
        // B29: todos os horários livres — o slice(0, 12) escondia os
        // demais sem avisar quantos existiam.
        opcoes: horarios.map((h) => ({ rotulo: h, valor: h })),
        escolher: (v: string) => {
          setEscolha((c) => ({ ...c, hora: v }));
          setMensagens((m) => [...m, { remetente: "usuario", texto: v }, { remetente: "ia", texto: "Confira os dados e escolha a forma de pagamento:" }]);
          setEtapa("confirmar");
        },
      };
    }
    return null;
  };

  const opcoes = opcoesEtapas();

  const dialogoRef = useRef<HTMLDivElement>(null);
  const compositorRef = useRef<HTMLDivElement>(null);
  useAcimaDoTeclado(compositorRef, aberto);
  useVoltarFecha(aberto, onFechar);
  useFocoDialogo(aberto, onFechar, dialogoRef);

  if (!aberto) return null;

  return (
    <div ref={dialogoRef} className="bpp-sobreposicao absolute inset-0 z-50 flex flex-col bp-painel bp2-v2 bp2-chat" role="dialog" aria-modal="true" aria-label={modoLaudo ? "Enviar laudo para a BION IA" : "Conversa com a BION IA"}>
      <input
        ref={inputArquivoRef}
        type="file"
        accept="application/pdf,image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setLaudoPendente(f);
        }}
      />
      {laudoPendente && (
        <ConsentimentoLaudoIA
          nomeArquivo={laudoPendente.name}
          onConcordar={() => {
            const f = laudoPendente;
            setLaudoPendente(null);
            void aoEscolherArquivo(f);
          }}
          onCancelar={() => {
            setLaudoPendente(null);
            if (inputArquivoRef.current) inputArquivoRef.current.value = "";
            setMensagens((m) => [
              ...m,
              { remetente: "ia", texto: "Tudo bem, não enviei o documento. Você pode mostrar o laudo ao médico durante a consulta." },
            ]);
          }}
        />
      )}

      {/* Cabeçalho */}
      <header className="px-5 py-4 bp-safe-top border-b border-bion-ink/8 dark:border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-gradient-to-br from-bion-sea to-bion-ink text-white inline-flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-bion-ink dark:text-bion-paper">BION IA</div>
            <div className={`text-xs font-medium ${iaPausada ? "text-amber-800 dark:text-amber-200" : "text-emerald-800 dark:text-emerald-200"}`}>
              {/* M-17: o selo só diz "Online agora" quando a IA está liberada de
                  fato; sem aceite (ou verificando) ele não promete atendimento. */}
              {pensando || enviandoLaudo || pagando
                ? "Digitando…"
                : iaPausada
                  ? "IA pausada no momento"
                  : iaLiberada === true
                    ? "Online agora"
                    : iaLiberada === null
                      ? "Verificando…"
                      : "IA desativada"}
            </div>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar conversa" className="rounded-full p-2.5 bp-glass text-bion-ink dark:text-bion-paper">
            <X className="w-5 h-5" />
          </button>
        </div>

      </header>

      {/* Mensagens */}
      <div className="flex-1 overflow-y-auto bp-coluna px-5 py-4 space-y-3" tabIndex={0} role="log" aria-label="Conversa com a Bion">
        {/* Modo laudo com histórico de outra abertura: cartão fixo de envio no
            topo (a conversa não começou pela mensagem contextual de laudo). */}
        {mostrarCartaoLaudo(intencao, mensagens) ? (
          <section aria-label="Enviar laudo" className="bp-glass bpp-animar p-4 text-bion-ink dark:text-bion-paper">
            <div className="flex items-center gap-2 text-sm font-bold mb-1">
              <FileUp className="w-4 h-4" /> Enviar laudo
            </div>
            <p className="text-sm opacity-90 mb-3">{TEXTO_ENVIO_LAUDO}</p>
            <button type="button"
              onClick={iniciarExame}
              disabled={enviandoLaudo || etapa !== null || iaLiberada !== true}
              className="bp-acao w-full py-3 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-40"
            >
              <FileUp className="w-4 h-4" /> Escolher arquivo do laudo
            </button>
          </section>
        ) : null}
        <ChatListaMensagens mensagens={mensagens} pensando={pensando} segundosEspera={segundosEspera} />
        {ofertaAgendar && etapa === null && !pensando && !anamneseAtiva ? (
          <section aria-label="Agendar consulta" className="rounded-2xl border border-bion-sea/40 bp-glass p-4 text-sm text-bion-ink dark:text-bion-paper space-y-2">
            <p className="font-semibold">Quer falar com um médico do BION?</p>
            {medicoOferta ? (
              <p>
                {medicoOferta.nome} · {medicoOferta.especialidade} · {fmtBRL(medicoOferta.valor)}
              </p>
            ) : null}
            <div className="flex gap-2">
              <button type="button" onClick={agendarComOferta} className="bp-acao flex-1 py-2.5 rounded-xl font-bold">
                Agendar consulta
              </button>
              <button type="button" onClick={() => setOfertaAgendar(null)} className="flex-1 py-2.5 rounded-xl border border-bion-ink/15 dark:border-white/15">
                Agora não
              </button>
            </div>
          </section>
        ) : null}
        {iaLiberada === false && iaRecusada && !anamneseAtiva ? (
          <AvisoSemIA onAtivar={() => setIaRecusada(false)} />
        ) : null}
        {iaLiberada === false && aceiteIndisponivel && !iaRecusada && !anamneseAtiva ? (
          <div className="bp-glass p-4 space-y-2">
            <p className="text-sm font-semibold text-bion-ink dark:text-bion-paper">
              Não consegui verificar seu aceite da BION IA
            </p>
            <p className="text-xs opacity-80">
              A conexão falhou ao consultar seu consentimento. Se você já aceitou, o aceite continua salvo — é só verificar de novo.
            </p>
            <button
              type="button"
              onClick={() => {
                setAceiteIndisponivel(false);
                setIaLiberada(null);
              }}
              className="bp-acao px-4 py-2.5 rounded-xl text-sm font-bold"
            >
              Verificar de novo
            </button>
          </div>
        ) : null}
        {iaLiberada === false && !aceiteIndisponivel && !iaRecusada && !anamneseAtiva ? (
          <CardAceiteIA
            onRecusar={() => {
              setAceiteIaPendente(null);
              setIaRecusada(true);
            }}
            onAceito={() => {
              // Atualização funcional: não sobrescreve a lista com estado velho
              // (antes o reenvio apagava o "Aceite registrado").
              const p = aceiteIaPendente;
              setAceiteIaPendente(null);
              setIaLiberada(true);
              setMensagens((m) => [...m, { remetente: "ia", texto: "BION IA ativada. Pode mandar sua pergunta." }]);
              if (p?.arquivo) setLaudoPendente(p.arquivo);
            }}
          />
        ) : null}
        {ultimaFalha && !pensando ? (
          <button
            type="button"
            onClick={() => void enviar(ultimaFalha, true)}
            className="rounded-full px-4 py-2 text-sm font-semibold bg-amber-500/15 text-amber-900 dark:text-amber-200 border border-amber-600/40 dark:border-amber-400/30 w-fit"
          >
            Tentar de novo
          </button>
        ) : null}

        {/* Confirmação + pagamento do agendamento */}
        {etapa === "confirmar" && (() => {
          const medicoRegistro = medicosAtivos.find((m) => m.nome === escolha.medico);
          return (
            <ResumoAgendamento
              escolha={escolha}
              medico={medicoRegistro}
              valor={medicoRegistro?.valor ?? 0}
              stripeAtivo={stripeAtivo}
              pagando={pagando}
              onPagar={() => void pagarEAgendar()}
              onCancelar={() => {
                setEtapa(null);
                setEscolha({});
                setMensagens((m) => [...m, { remetente: "ia", texto: "Sem problemas — o agendamento foi cancelado, nada foi cobrado. Posso ajudar em outra coisa?" }]);
              }}
            />
          );
        })()}

        {etapa === "confirmar" && aceiteTermos.pedirAceite ? (
          <CaixaAceiteTermosNoFluxo onAceito={aceiteTermos.aoAceitar} />
        ) : etapa === "confirmar" && aceiteTermos.aceitoAgora ? (
          <AvisoAceiteRegistrado />
        ) : null}

        {pagamentoConsultaId ? (
          <PagamentoReservado consultaId={pagamentoConsultaId} onFechar={() => setPagamentoConsultaId(null)} />
        ) : null}

        {/* Etapa documentos da anamnese: caixa de upload */}
        {anamneseAtiva?.etapa === "documentos" && (
          <div className="bp-glass p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-bion-ink dark:text-bion-paper mb-1">
              <FileUp className="w-4 h-4" /> Exame ou documento para o médico?
            </div>
            <p className="text-xs opacity-80 mb-3">Anexe PDF ou foto — a IA confere seu nome no documento antes de processar.</p>
            <div className="flex gap-2">
              <button type="button" onClick={anexarDocumentoAnamnese} className="bp-acao flex-1 py-3 text-sm inline-flex items-center justify-center gap-2">
                <FileUp className="w-4 h-4" /> Anexar documento
              </button>
              <button type="button"
                onClick={() => void enviarAnamnese("Não tenho nenhum documento para enviar.")}
                className="rounded-full border border-bion-ink/20 dark:border-white/20 px-4 py-3 text-sm font-semibold text-bion-ink dark:text-bion-paper"
              >
                Não tenho
              </button>
            </div>
          </div>
        )}

        {/* Etapa fechamento: revisão e conclusão */}
        {anamneseAtiva?.etapa === "fechamento" && !pensando && (
          <div className="bp-glass p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-bion-ink dark:text-bion-paper mb-1">
              <BadgeCheck className="w-4 h-4" /> Tudo pronto para o médico
            </div>
            <p className="text-xs opacity-80 mb-3">Ao concluir, o médico recebe sua triagem antes do atendimento.</p>
            <button type="button" onClick={() => void concluirAnamneseAgora()} className="bp-acao w-full py-3 text-sm inline-flex items-center justify-center gap-2">
              <BadgeCheck className="w-4 h-4" /> Concluir triagem e enviar ao médico
            </button>
            <button type="button" onClick={() => void pularAnamneseAgora()} className="w-full mt-2 py-2 text-xs text-muted-foreground underline">
              Pular triagem (opcional)
            </button>
          </div>
        )}

        {/* Retomada: triagens em andamento de consultas confirmadas na janela */}
        {mensagens.length > 0 && etapa === null && !anamneseAtiva && anamnesesPendentes.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs opacity-80">Triagem opcional — ajuda o médico, mas você pode pular.</p>
            <div className="flex flex-wrap gap-2">
            {anamnesesPendentes.map((a) => {
              const c = consultas.find((x) => x.id === a.consultaId);
              return (
                <div key={a.id} className="flex flex-wrap gap-2 items-center">
                <button type="button"
                  onClick={() => retomarAnamnese(a)}
                  className="rounded-full bg-emerald-600/10 border border-emerald-600/30 px-4 py-2.5 text-sm font-semibold text-emerald-800 dark:text-emerald-200 inline-flex items-center gap-1.5"
                >
                  <Stethoscope className="w-4 h-4" />
                  Continuar triagem — {a.especialidade} com {a.medico}
                  {c ? ` · ${c.data} às ${c.hora}` : ""}
                </button>
                <button type="button"
                  onClick={() => void pularAnamneseAgora(a.consultaId)}
                  className="rounded-full bg-muted border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/80"
                >
                  Pular triagem
                </button>
                </div>
              );
            })}
            </div>
          </div>
        )}

        {/* Atalhos úteis durante a anamnese */}
        {anamneseAtiva && !pensando && !["documentos", "fechamento"].includes(anamneseAtiva.etapa) && (
          <div className="flex gap-2 overflow-x-auto bp-coluna">
            {["Não sei informar", "Pode pular esta parte", "Voltar um pouco: quero corrigir algo"].map((chip) => (
              <button type="button"
                key={chip}
                onClick={() => void enviarAnamnese(chip)}
                className="shrink-0 rounded-full bg-bion-sea/10 dark:bg-[#9DBCF7]/10 border border-bion-sea/25 dark:border-[#9DBCF7]/25 px-4 py-2 text-xs font-semibold text-bion-sea dark:text-[#9DBCF7]"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

        {/* Chips iniciais quando só existe a saudação (modo geral) */}
        {mensagens.length === 1 && etapa === null && !anamneseAtiva && !modoLaudo && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={iniciarAgendamento} className="rounded-full bg-bion-sea/10 dark:bg-[#9DBCF7]/10 border border-bion-sea/25 dark:border-[#9DBCF7]/25 px-4 py-2.5 text-sm font-semibold text-bion-sea dark:text-[#9DBCF7]">
              Agendar consulta
            </button>
            {iaLiberada === true ? <button type="button" onClick={iniciarExame} className="rounded-full bg-bion-sea/10 dark:bg-[#9DBCF7]/10 border border-bion-sea/25 dark:border-[#9DBCF7]/25 px-4 py-2.5 text-sm font-semibold text-bion-sea dark:text-[#9DBCF7]">
              Enviar laudo de exame
            </button> : null}
          </div>
        )}

        {/* Ação principal do modo laudo: a conversa já abriu com a mensagem
            contextual — o botão executa o mesmo caminho do chip de laudo
            (iniciarExame → seletor de arquivo → aceite → upload). */}
        {mostrarAcaoLaudo(intencao, mensagens) && etapa === null && !anamneseAtiva && (
          <button type="button"
            onClick={iniciarExame}
            disabled={enviandoLaudo || etapa !== null || iaLiberada !== true}
            className="bp-acao w-full py-3 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <FileUp className="w-4 h-4" /> Escolher arquivo do laudo
          </button>
        )}

        <div ref={fimRef} />
      </div>

        {/* Opções da etapa atual do wizard (desenho da agenda do médico) */}
        {opcoes && etapa && etapa !== "confirmar" && (
          <div className="bp2-assist-raiz px-5 pb-2">
            <AssistenteAgendamento
              etapa={etapa}
              opcoes={opcoes}
              medicos={medicosAtivos}
              escolha={escolha}
              agenda={agendaChat}
              onAbrirAgenda={
                onAbrirAgenda
                  ? () => {
                      const inicio = { especialidade: escolha.especialidade, medico: escolha.medico };
                      setEtapa(null);
                      setEscolha({});
                      onAbrirAgenda(inicio);
                    }
                  : undefined
              }
              onVoltar={
                etapa !== "especialidade"
                  ? () => {
                      const anterior: Record<string, Etapa> = { medico: "especialidade", dia: "medico", hora: "dia", confirmar: "hora" };
                      const volta = (etapa && anterior[etapa]) || null;
                      if (volta) {
                        setEtapa(volta);
                        setEscolha((c) => (volta === "especialidade" ? {} : volta === "medico" ? { especialidade: c.especialidade } : volta === "dia" ? { especialidade: c.especialidade, medico: c.medico } : { ...c, hora: undefined }));
                      }
                    }
                  : undefined
              }
            />
          </div>
        )}


      {/* Entrada */}
      <div ref={compositorRef} className="px-5 pb-5 bp-safe-bottom transition-[padding] duration-200">
        {anamneseAtiva && triagemSemIa ? (
          <div className="mb-2 space-y-2">
            {cardTriagemIa ? (
              <CardAceiteIA
                onAceito={() => {
                  setCardTriagemIa(false);
                  setTriagemSemIa(false);
                  setIaLiberada(true);
                }}
                onRecusar={() => setCardTriagemIa(false)}
              />
            ) : (
              <AvisoTriagemSemIA onAtivar={() => setCardTriagemIa(true)} />
            )}
          </div>
        ) : null}
        <p className="text-xs text-bion-ink/80 dark:text-bion-paper/80 mb-2 px-2 inline-flex items-center gap-1.5" role="note">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden /> {AVISO_DADOS_PESSOAIS_IA}
        </p>
        <div className="bp-glass flex items-center gap-2 !rounded-full p-2 pl-5">
          <input
            value={entrada}
            onChange={(e) => {
              setEntrada(e.target.value);
              // Digitar sai do wizard — o que o usuário escreve vale mais
              if (etapa !== null && !anamneseAtiva) {
                setEtapa(null);
                setEscolha({});
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                enviarComIntencao(entrada);
              }
            }}
            placeholder={
              anamneseAtiva
                ? "Conte com suas palavras…"
                : iaLiberada === true
                  ? "Pergunte à BION IA…"
                  : iaLiberada === null
                    ? "Verificando seu aceite…"
                    : "BION IA desativada"
            }
            aria-label={anamneseAtiva ? "Resposta para a anamnese" : "Mensagem para a BION IA"}
            disabled={pensando || enviandoLaudo || (etapa !== null && !anamneseAtiva) || (!anamneseAtiva && iaLiberada !== true)}
            className="flex-1 bg-transparent outline-none text-sm text-bion-ink dark:text-bion-paper placeholder:text-bion-ink/60 dark:placeholder:text-white/60 disabled:opacity-50"
          />
          {!anamneseAtiva && (
            <button type="button"
              onClick={iniciarExame}
              disabled={enviandoLaudo || etapa !== null || iaLiberada !== true}
              aria-label="Anexar laudo de exame"
              className="p-2.5 rounded-full text-bion-ink/75 dark:text-bion-paper/75 hover:bg-bion-ink/5 dark:hover:bg-white/10 disabled:opacity-40"
            >
              <FileUp className="w-5 h-5" />
            </button>
          )}
          <button type="button"
            onClick={() => enviarComIntencao(entrada)}
            disabled={!entrada.trim() || pensando || enviandoLaudo || (etapa !== null && !anamneseAtiva) || (!anamneseAtiva && iaLiberada !== true)}
            aria-label="Enviar mensagem"
            className="bp-acao w-11 h-11 inline-flex items-center justify-center disabled:opacity-40"
          >
            <ArrowUp className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
