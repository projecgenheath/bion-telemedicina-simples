"use client";

import { ROTULOS_ANAMNESE } from "@/components/bion/consulta/rotulos-anamnese";
import { AVISO_DADOS_PESSOAIS_IA } from "@/lib/consentimento-ia";
import {
  arquivoParaEnvio,
  atalhosVisiveis,
  linhasPerfilTriagem,
  perguntaVisivel,
  textoRespostaCartao,
  type LinhaPerfilTriagem,
} from "@/lib/triagem-cartoes";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useVoltarFecha } from "./useVoltarFecha";
import { useFocoDialogo } from "./useFocoDialogo";
import { ArrowLeft, ArrowRight, Camera, Check, ImagePlus, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { useBion } from "@/lib/bion-store";
import { ETAPAS_ANAMNESE, type RespostaAnamnese } from "./chat-bion-types";
import { AvisoTriagemSemIA, ConsentimentoIA } from "./ConsentimentoIA";
import { acaoRodapeTriagem } from "./triagem-rodape";

const DOENCA_NO_PERFIL = new Set(["Alergias", "Doenças no perfil"]);

function linhasDoCard(id: string, linhas: LinhaPerfilTriagem[]): LinhaPerfilTriagem[] {
  if (id === "identificacao") return linhas.filter((l) => !DOENCA_NO_PERFIL.has(l.rotulo) && l.rotulo !== "Medicamentos no perfil");
  if (id === "antecedentes") return linhas.filter((l) => DOENCA_NO_PERFIL.has(l.rotulo));
  if (id === "medicamentos") return linhas.filter((l) => l.rotulo === "Medicamentos no perfil");
  if (id === "fechamento") return linhas;
  return [];
}

/** A API exige extensão conhecida. Foto sem nome ganha .jpg; as outras ficam. */
function arquivoNomeado(bruto: File): File {
  const base = arquivoParaEnvio(bruto);
  const nome = base.name.trim() || "exame";
  if (/\.(pdf|jpe?g|png|heic|webp)$/i.test(nome)) return base.name === nome ? base : new File([base], nome, { type: base.type });
  const porTipo: Record<string, string> = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heic",
  };
  return new File([base], `${nome}.${porTipo[base.type] ?? "jpg"}`, { type: base.type || "image/jpeg" });
}

const DICAS: Record<string, string> = {
  identificacao: "Os dados do seu perfil estão certos?",
  queixa: "O que mais te incomoda hoje?",
  historia: "Quando começou, o que piora e o que alivia?",
  sistemas: "Além disso, sentiu mais alguma coisa?",
  antecedentes: "Doenças, cirurgias ou alergias importantes?",
  familia: "Algo na família que importe para esta consulta?",
  habitos: "Cigarro, álcool, exercício, sono?",
  gineco: "Faz sentido falar de história ginecológica?",
  psicossocial: "Como estão o humor, o sono e a rotina?",
  medicamentos: "O que você toma hoje?",
  documentos: "Tem exame para anexar depois?",
  fechamento: "Pode enviar o resumo ao médico?",
};

export function TriagemSlides({
  consultaId,
  medico,
  especialidade,
  quando,
  onFechar,
}: {
  consultaId: string;
  medico: string;
  especialidade: string;
  quando: string;
  onFechar: () => void;
}) {
  const { aplicarDelta, pularAnamnese, concluirAnamnese, anamneses, pacientePerfil, sessao, registrarDocAnamnese } = useBion();
  const faixaRef = useRef<HTMLDivElement>(null);
  const fotoRef = useRef<HTMLInputElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const gesto = useRef<{ x: number; y: number } | null>(null);
  const [indice, setIndice] = useState(0);
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  // M-46: o POST inicial da triagem também acendia `enviando`, e o botão
  // nascia escrito "Enviando…" antes de o paciente responder qualquer coisa.
  // `abrindo` cobre só a abertura.
  const [abrindo, setAbrindo] = useState(true);
  // Triagem sem a IA (falta consentimento): aviso + folha de consentimento.
  const [semIa, setSemIa] = useState(false);
  const [pedirConsentimento, setPedirConsentimento] = useState(false);
  const [respondidos, setRespondidos] = useState<Record<string, string>>({});
  const [etapaServidor, setEtapaServidor] = useState("identificacao");
  const [pronta, setPronta] = useState(false);
  // M17: abertura que falha ganha estado próprio + retry (antes o !res.ok
  // era ignorado em silêncio e a triagem abria "vazia" sem explicação).
  const [erroAbertura, setErroAbertura] = useState(false);
  const [tentativaAbertura, setTentativaAbertura] = useState(0);
  const [anexando, setAnexando] = useState(false);
  const [fotos, setFotos] = useState<string[]>([]);
  const linhasPerfil = useMemo(() => linhasPerfilTriagem(pacientePerfil), [pacientePerfil]);

  const idxServidor = Math.max(0, ETAPAS_ANAMNESE.findIndex((e) => e.id === etapaServidor));

  const textoColeta = textoRespostaCartao;

  const hidratar = (etapa: string | undefined, coleta: Record<string, Record<string, unknown>> | undefined, concluida?: boolean) => {
    if (etapa) setEtapaServidor(etapa);
    if (concluida) setPronta(true);
    const feitos: Record<string, string> = {};
    for (const e of ETAPAS_ANAMNESE) {
      const t = textoColeta(coleta?.[e.id]);
      if (t) feitos[e.id] = t;
    }
    if (Object.keys(feitos).length) setRespondidos((r) => ({ ...feitos, ...r }));
    // Mesmo limite do irPara: nunca cai num card que não está na tela.
    const i = Math.max(0, ETAPAS_ANAMNESE.findIndex((e) => e.id === (etapa ?? "identificacao")));
    setIndice(i);
    requestAnimationFrame(() => {
      const el = faixaRef.current?.children[i] as HTMLElement | undefined;
      el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    });
  };

  const aplicarRespostaApi = (json: RespostaAnamnese) => {
    aplicarDelta(json);
    if (typeof json.semIa === "boolean") setSemIa(json.semIa);
    const ana = json.anamnese as { etapa?: string; coleta?: Record<string, Record<string, unknown>>; status?: string } | undefined;
    hidratar(json.etapa ?? ana?.etapa, ana?.coleta, json.concluida || ana?.status === "concluida");
  };

  useEffect(() => {
    const a = anamneses.find((x) => x.consultaId === consultaId);
    if (a) hidratar(a.etapa, a.coleta, a.status === "concluida");
     
  }, [consultaId]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setAbrindo(true);
      try {
        const res = await fetch("/api/anamnese", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ consultaId, historico: [], cartao: true }),
        });
        const json = (await res.json()) as RespostaAnamnese;
        if (!vivo) return;
        if (res.ok) {
          setErroAbertura(false);
          aplicarRespostaApi(json);
        } else {
          // M17: falha do POST inicial (portões do A1, rede, 5xx) não é mais
          // silêncio — a tela mostra o erro e oferece tentar de novo.
          setErroAbertura(true);
        }
      } catch {
        if (vivo) setErroAbertura(true);
      } finally {
        if (vivo) setAbrindo(false);
      }
    })();
    return () => {
      vivo = false;
    };

  }, [consultaId, tentativaAbertura]);

  const enviar = async (texto: string): Promise<boolean> => {
    const t = texto.trim();
    if (!t || enviando || pronta) return false;
    const etapaAtual = ETAPAS_ANAMNESE[idxServidor]?.id ?? etapaServidor;
    setEnviando(true);
    try {
      const res = await fetch("/api/anamnese", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consultaId, mensagem: t, historico: [], cartao: true }),
      });
      const json = (await res.json()) as RespostaAnamnese;
      if (!res.ok) throw new Error(json.erro ?? "Falha");
      // M17: a etapa só é marcada como respondida (e o rascunho limpo)
      // DEPOIS que o servidor confirmou. Em falha, nada muda na tela: o
      // rascunho continua no campo e o progresso não avança.
      setRespondidos((r) => ({ ...r, [etapaAtual]: t }));
      setRascunhos((r) => ({ ...r, [etapaAtual]: "" }));
      aplicarRespostaApi(json);
      return true;
    } catch {
      toast.error("Não enviei essa resposta. Ela continua no campo para tentar de novo.");
      return false;
    } finally {
      setEnviando(false);
    }
  };

  // Pergunta anterior: grava a frase nova nessa etapa e não avança a atual.
  const enviarCorrecao = async (etapaId: string, texto: string) => {
    const t = texto.trim();
    if (!t || enviando || pronta) return;
    setEnviando(true);
    try {
      const res = await fetch("/api/anamnese", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consultaId, mensagem: t, historico: [], cartao: true, corrigirEtapa: etapaId }),
      });
      const json = (await res.json()) as RespostaAnamnese;
      if (!res.ok) throw new Error(json.erro ?? "Falha");
      aplicarRespostaApi(json);
      setRespondidos((r) => ({ ...r, [etapaId]: t }));
      setRascunhos((r) => ({ ...r, [etapaId]: t }));
    } catch {
      toast.error("Não atualizei essa resposta. Ela continua no campo para tentar de novo.");
    } finally {
      setEnviando(false);
    }
  };

  // A revisão não precisa de uma frase falsa: o que vai ao médico já está
  // na tela. Se a pessoa escreveu um acréscimo, ele entra antes do envio.
  const enviarFechamento = async (texto: string) => {
    if (enviando || anexando) return;
    const t = texto.trim();
    if (t) {
      const ok = await enviar(t);
      if (!ok) return;
    }
    await concluir();
  };

  const anexarExame = async (bruto: File) => {
    if (anexando || enviando || pronta) return;
    const arquivo = arquivoNomeado(bruto);
    setAnexando(true);
    try {
      const fd = new FormData();
      fd.append("file", arquivo);
      fd.append("nome", arquivo.name);
      fd.append("tipo", "exame");
      fd.append("consulta", "Triagem");
      if (sessao.id) fd.append("pacienteId", sessao.id);
      fd.append("consultaId", consultaId);
      const res = await fetch("/api/arquivos", { method: "POST", body: fd, credentials: "include" });
      const json = (await res.json().catch(() => ({}))) as { erro?: string };
      if (!res.ok) {
        toast.error(json.erro || "Não consegui anexar o exame. Ele não foi para esta consulta.");
        return;
      }
      registrarDocAnamnese(consultaId, {
        nome: arquivo.name,
        tipo: "exame",
        exameImportado: false,
      });
      setFotos((lista) => [...lista, arquivo.name]);
      const nota = (rascunhos.documentos ?? "").trim();
      await enviar(nota || "Pronto, enviei a foto do exame.");
    } catch {
      toast.error("Não consegui anexar o exame. Ele não foi para esta consulta.");
    } finally {
      setAnexando(false);
    }
  };

  const aoEscolherArquivo = (e: ChangeEvent<HTMLInputElement>) => {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (arquivo) void anexarExame(arquivo);
  };

  const concluir = async () => {
    // Trava de reentrada: dois toques mandavam dois PATCH /api/anamnese.
    if (enviando) return;
    setEnviando(true);
    const ok = await concluirAnamnese(consultaId);
    setEnviando(false);
    if (ok) {
      toast.success("Triagem enviada ao médico");
      onFechar();
    }
  };

  // Fase 3: o botão "Pular" do topo chamava `void pularTudo` (sem os
  // parênteses) e não fazia nada. Agora chama de verdade e evita clique duplo.
  const [confirmandoPulo, setConfirmandoPulo] = useState(false);
  const pularTudo = async () => {
    if (enviando) return;
    // Pular dispensa a triagem inteira: pede um segundo toque para confirmar.
    if (!confirmandoPulo) {
      setConfirmandoPulo(true);
      return;
    }
    setEnviando(true);
    const ok = await pularAnamnese(consultaId);
    setEnviando(false);
    setConfirmandoPulo(false);
    if (ok) {
      toast.success("Triagem pulada — consulta segue confirmada");
      onFechar();
    }
  };

  const irPara = (i: number) => {
    const limite = pronta ? ETAPAS_ANAMNESE.length - 1 : idxServidor;
    const n = Math.max(0, Math.min(limite, i));
    setIndice(n);
    requestAnimationFrame(() => {
      const el = faixaRef.current?.children[n] as HTMLElement | undefined;
      el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    });
  };

  // Só aparecem os cards já liberados: os de trás (respondidos) e o atual,
  // que sempre tem campo. Cards futuros não aparecem mais sem campo.
  const visiveis = pronta ? ETAPAS_ANAMNESE : ETAPAS_ANAMNESE.slice(0, idxServidor + 1);
  const etapa = ETAPAS_ANAMNESE[indice] ?? ETAPAS_ANAMNESE[0];
  const progresso = useMemo(() => {
    const n = pronta ? ETAPAS_ANAMNESE.length : Math.max(idxServidor, Object.keys(respondidos).length);
    return Math.min(100, Math.round((n / ETAPAS_ANAMNESE.length) * 100));
  }, [idxServidor, respondidos, pronta]);

  const dialogoRef = useRef<HTMLDivElement>(null);
  useVoltarFecha(true, onFechar);
  useFocoDialogo(true, onFechar, dialogoRef);

  return (
    <div ref={dialogoRef} className="absolute inset-0 z-[70] flex flex-col bpp-sheet bp2-sheet bp2-v2 bp2-triagem" role="dialog" aria-modal="true" aria-label="Triagem">
      {pedirConsentimento ? (
        <ConsentimentoIA
          onAceito={() => {
            setPedirConsentimento(false);
            setSemIa(false);
            toast.success("BION IA ativada. As próximas respostas da triagem já usam a IA.");
          }}
          onRecusar={() => setPedirConsentimento(false)}
        />
      ) : null}
      <header className="px-4 pt-3 pb-2 flex items-center gap-3">
        <button type="button" onClick={onFechar} className="rounded-full p-2 bpp-sheet-chip" aria-label="Fechar">
          <X className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold uppercase tracking-wider bpp-sheet-suave">Triagem</div>
          <div className="text-sm font-bold truncate">{especialidade}</div>
          <div className="text-xs bpp-sheet-suave truncate">
            {medico} · {quando}
          </div>
        </div>
        <button type="button" onClick={() => void pularTudo()} disabled={enviando || abrindo} className="bion-toque min-h-11 rounded-full px-3 text-xs font-semibold bpp-sheet-suave disabled:opacity-40"
          aria-label={confirmandoPulo ? "Confirmar: pular a triagem inteira" : "Pular a triagem"}
        >
          {confirmandoPulo ? "Pular tudo?" : "Pular"}
        </button>
      </header>

      <div className="px-4 pb-2">
        <div className="h-1.5 rounded-full bpp-sheet-chip bp2-triagem-trilho overflow-hidden">
          <div className="h-full bp2-triagem-barra transition-all motion-reduce:transition-none" style={{ width: `${progresso}%` }} />
        </div>
        <div className="mt-1 text-xs bpp-sheet-suave">
          {indice + 1} / {ETAPAS_ANAMNESE.length} · {etapa.rotulo}
        </div>
      </div>

      {erroAbertura && (
        <div className="mx-4 mb-2 flex items-center gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 dark:border-red-500/40 dark:bg-red-500/10" role="alert">
          <p className="flex-1 text-sm font-medium text-red-800 dark:text-red-200">
            Não consegui abrir sua triagem agora. Tente de novo — suas respostas anteriores estão salvas.
          </p>
          <button
            type="button"
            onClick={() => setTentativaAbertura((n) => n + 1)}
            disabled={enviando}
            className="shrink-0 rounded-full bg-red-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
          >
            {abrindo ? "Abrindo…" : enviando ? "Tentando…" : "Tentar de novo"}
          </button>
        </div>
      )}

      <input ref={fotoRef} type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Tirar foto do exame" onChange={aoEscolherArquivo} />
      <input ref={arquivoRef} type="file" accept="image/*,application/pdf" className="sr-only" aria-label="Escolher arquivo do exame" onChange={aoEscolherArquivo} />

      <div
        ref={faixaRef}
        className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden snap-x snap-mandatory flex gap-3 px-4 pb-4 touch-pan-x"
        style={{ WebkitOverflowScrolling: "touch" }}
        onScroll={(e) => {
          const el = e.currentTarget;
          const card = el.children[0] as HTMLElement | undefined;
          const passo = (card?.offsetWidth ?? el.clientWidth) + 12;
          const i = Math.round(el.scrollLeft / Math.max(1, passo));
          if (i !== indice && i >= 0 && i < el.children.length) setIndice(i);
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("textarea, input, button")) return;
          gesto.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          if (!gesto.current) return;
          const dx = e.clientX - gesto.current.x;
          const dy = e.clientY - gesto.current.y;
          gesto.current = null;
          if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
          irPara(indice + (dx < 0 ? 1 : -1));
        }}
      >
        {visiveis.map((item, i) => {
          const acaoRodape = acaoRodapeTriagem({
            pronta,
            indiceCard: i,
            totalEtapas: ETAPAS_ANAMNESE.length,
            indiceServidor: idxServidor,
            respondida: !!respondidos[item.id],
          });
          return (
          <article
            key={item.id}
            className={`snap-center shrink-0 w-[86vw] max-w-md h-full overflow-y-auto overscroll-contain rounded-3xl border p-5 flex flex-col ${
              i === indice ? "bp2-triagem-atual" : "bp2-triagem-outro"
            }`}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-bion-sea dark:text-[#C4B5FD]">
                {String(i + 1).padStart(2, "0")} · {item.rotulo}
              </span>
              {respondidos[item.id] ? <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400" /> : <Sparkles className="w-4 h-4 bpp-sheet-suave" />}
            </div>
            <p className="text-[17px] font-semibold leading-snug">
              {pronta && i === ETAPAS_ANAMNESE.length - 1
                ? "Tudo certo. Envie ao médico quando quiser."
                : (perguntaVisivel(item.id, pacientePerfil) ?? DICAS[item.id])}
            </p>
            {linhasDoCard(item.id, linhasPerfil).length ? (
              <dl className="mt-3 space-y-1.5">
                {linhasDoCard(item.id, linhasPerfil).map((linha) => (
                  <div key={linha.rotulo} className="flex items-baseline justify-between gap-3 text-sm">
                    <dt className="bpp-sheet-suave">{linha.rotulo}</dt>
                    <dd className="text-right font-semibold">{linha.valor}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {item.id === "fechamento"
              ? ETAPAS_ANAMNESE.filter((e) => e.id !== "fechamento" && respondidos[e.id]).map((e) => (
                  <p key={e.id} className="mt-2 text-sm">
                    <span className="bpp-sheet-suave">{ROTULOS_ANAMNESE[e.id] ?? e.rotulo}: </span>
                    <span className="font-semibold">{respondidos[e.id]}</span>
                  </p>
                ))
              : null}
            {item.id === "fechamento" && fotos.length ? (
              <p className="mt-2 text-sm">
                <span className="bpp-sheet-suave">Exame nesta consulta: </span>
                <span className="font-semibold">{fotos.join(", ")}</span>
              </p>
            ) : null}
            {item.id === "fechamento" && !linhasPerfil.length && !ETAPAS_ANAMNESE.some((e) => e.id !== "fechamento" && respondidos[e.id]) && !fotos.length ? (
              <p className="mt-3 text-sm bpp-sheet-suave">Ainda não há respostas salvas nesta triagem.</p>
            ) : null}
            {item.id === "documentos" && fotos.length ? <p className="mt-3 text-sm font-semibold">Nesta consulta: {fotos.join(", ")}</p> : null}
            {(() => {
              const corrigindo = !pronta && i < idxServidor;
              const atual = !pronta && i === idxServidor;
              const salva = respondidos[item.id] ?? "";
              const rascunhoCard = rascunhos[item.id] ?? (corrigindo ? salva : "");
              const mudou = corrigindo && rascunhoCard.trim() !== salva.trim() && rascunhoCard.trim().length > 0;
              return (
                <>
                  {salva && !atual && !corrigindo ? <p className="mt-3 text-sm bpp-sheet-suave">Você: {salva}</p> : null}
                  {atual || corrigindo ? (
                    <>
                      {item.id === "documentos" && atual ? (
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button type="button" disabled={anexando || enviando} onClick={() => fotoRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold bpp-sheet-chip border bpp-sheet-borda disabled:opacity-40">
                            <Camera className="w-3.5 h-3.5" /> {anexando ? "Enviando foto…" : "Tirar foto"}
                          </button>
                          <button type="button" disabled={anexando || enviando} onClick={() => arquivoRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold bpp-sheet-chip border bpp-sheet-borda disabled:opacity-40">
                            <ImagePlus className="w-3.5 h-3.5" /> Escolher arquivo
                          </button>
                        </div>
                      ) : null}
                      <div className="mt-4 flex flex-wrap gap-2">
                        {atalhosVisiveis(item.id, pacientePerfil).map((atalho) => (
                          <button
                            key={atalho}
                            type="button"
                            disabled={enviando || anexando}
                            onClick={() => void (corrigindo ? enviarCorrecao(item.id, atalho) : enviar(atalho))}
                            className="rounded-full px-3 py-2 text-xs font-semibold bpp-sheet-chip border bpp-sheet-borda"
                          >
                            {atalho}
                          </button>
                        ))}
                      </div>
                      {atual && semIa ? <div className="mt-4"><AvisoTriagemSemIA onAtivar={() => setPedirConsentimento(true)} /></div> : null}
                      {atual ? (
                        <p className="mt-4 text-xs bpp-sheet-suave" role="note">
                          {AVISO_DADOS_PESSOAIS_IA}
                        </p>
                      ) : null}
                      <textarea
                        value={rascunhoCard}
                        onChange={(e) => setRascunhos((r) => ({ ...r, [item.id]: e.target.value }))}
                        rows={3}
                        aria-label="Sua resposta"
                        placeholder={item.id === "fechamento" ? "Se quiser, acrescente algo antes de enviar…" : "Escreva sua resposta aqui…"}
                        className="mt-2 w-full min-h-24 shrink-0 rounded-2xl border bpp-sheet-borda p-3 text-sm bpp-sheet-campo"
                      />
                    </>
                  ) : null}
                  <div className="mt-auto pt-4 flex items-center gap-2">
                    <button type="button" disabled={i === 0} onClick={() => irPara(i - 1)} className="rounded-full p-2.5 bpp-sheet-chip disabled:opacity-30" aria-label="Anterior">
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    {acaoRodape === "enviar-medico" ? (
                      <button type="button" onClick={() => void concluir()} disabled={enviando || abrindo} className="flex-1 rounded-2xl py-3 text-sm font-bold bp2-triagem-enviar disabled:opacity-50">
                        {enviando ? "Enviando…" : "Enviar ao médico"}
                      </button>
                    ) : acaoRodape === "continuar" && item.id === "fechamento" ? (
                      <button type="button" onClick={() => void enviarFechamento(rascunhos[item.id] ?? "")} disabled={enviando || abrindo || anexando} className="flex-1 rounded-2xl py-3 text-sm font-bold bp2-triagem-enviar disabled:opacity-50">
                        {enviando ? "Enviando…" : "Enviar ao médico"}
                      </button>
                    ) : acaoRodape === "continuar" ? (
                      <>
                        {/* "Pular" registra "Não sei informar", a mesma frase do motor. */}
                        <button type="button" onClick={() => void enviar("Não sei informar")} disabled={anexando} className="text-xs font-semibold bpp-sheet-suave px-2">
                          Pular
                        </button>
                        <button type="button" disabled={enviando || abrindo || anexando || !(rascunhos[item.id] ?? "").trim()} onClick={() => void enviar(rascunhos[item.id] ?? "")} className="flex-1 rounded-2xl py-3 text-sm font-bold bpp-sheet-primario disabled:opacity-40">
                          {enviando || anexando ? "Enviando…" : "Continuar"}
                        </button>
                      </>
                    ) : mudou ? (
                      <button type="button" disabled={enviando || anexando} onClick={() => void enviarCorrecao(item.id, rascunhoCard)} className="flex-1 rounded-2xl py-3 text-sm font-bold bpp-sheet-primario disabled:opacity-40">
                        {enviando ? "Salvando…" : "Atualizar"}
                      </button>
                    ) : (
                      <button type="button" onClick={() => irPara(idxServidor)} className="flex-1 rounded-2xl py-3 text-sm font-bold bpp-sheet-chip">
                        Ir para a pergunta {idxServidor + 1}
                      </button>
                    )}
                    <button type="button" disabled={i >= visiveis.length - 1} onClick={() => irPara(i + 1)} className="rounded-full p-2.5 bpp-sheet-chip disabled:opacity-30" aria-label="Próximo">
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </>
              );
            })()}
          </article>
          );
        })}
      </div>
    </div>
  );
}
