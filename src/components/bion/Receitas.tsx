"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Pill,
  Award,
  Download,
  Plus,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  ClipboardList,
} from "lucide-react";
import { EstadoVazio } from "@/components/bion/ui/EstadoVazio";
import { useBion, type Documento } from "@/lib/bion-store";
import { gerarDocumentoPDF } from "@/lib/receita-pdf";
import { ModalBion } from "@/components/bion/ModalBion";

export function docTexto(d: Documento) {
  const linhas = [
    d.titulo,
    "",
    `Paciente: ${d.paciente}`,
    `Médico: ${d.medico}`,
    `Data: ${d.data}`,
    "",
    d.medicamento ? `Medicamento: ${d.medicamento}` : "",
    d.posologia ? `Posologia: ${d.posologia}` : "",
    d.duracao ? `Duração: ${d.duracao}` : "",
    "",
    d.conteudo,
    d.observacoes ? `\nObservações: ${d.observacoes}` : "",
    "",
    "BION — Telemedicina",
  ];
  return linhas.filter((l) => l !== "").join("\n");
}

/** Ícone do documento, escolhido pelo tipo. Componente de módulo (estável). */
function IconeDoc({ tipo, className }: { tipo: Documento["tipo"]; className?: string }) {
  if (tipo === "receita") return <Pill className={className} />;
  if (tipo === "exame" || tipo === "exame_solicitado") return <ClipboardList className={className} />;
  return <Award className={className} />;
}

/** Ícone pela natureza REAL do documento (A11): pedido de exame não é atestado. */
export function iconeDocumento(tipo: Documento["tipo"]) {
  if (tipo === "receita") return Pill;
  if (tipo === "exame" || tipo === "exame_solicitado") return ClipboardList;
  return Award;
}

export function baixarDoc(d: Documento) {
  gerarDocumentoPDF(d);
  toast.success("PDF timbrado baixado", { description: d.titulo });
}

export function baixarDocTxt(d: Documento) {
  const blob = new Blob([docTexto(d)], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${d.titulo
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase()}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------- Visualizador embutido ---------- */
export function VisualizadorDoc({
  docs,
  index,
  onIndex,
  onClose,
}: {
  docs: Documento[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const d = docs[index];
  if (!d) return null;
  return (
    <ModalBion
      aberto
      onFechar={onClose}
      titulo={d.titulo}
      largura="max-w-2xl"
      sheet
      overlay="bg-foreground/50"
    >
      <div className="bg-card w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl max-h-[88vh] flex flex-col sm:my-6">
        <div className="flex items-center gap-3 p-4 border-b">
          <div className="w-10 h-10 rounded-xl bg-primary-soft flex items-center justify-center shrink-0">
            <IconeDoc tipo={d.tipo} className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate">{d.titulo}</div>
            <div className="text-xs text-muted-foreground truncate">
              {d.medico} • {d.data}
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-muted" aria-label="Fechar">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          <div className="rounded-2xl border bg-background p-5 space-y-3">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">
              Documento digital (sem assinatura ICP-Brasil)
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <Campo label="Paciente" valor={d.paciente} />
              <Campo label="Médico" valor={d.medico} />
              {d.medicamento && <Campo label="Medicamento" valor={d.medicamento} />}
              {d.posologia && <Campo label="Posologia" valor={d.posologia} />}
              {d.duracao && <Campo label="Duração" valor={d.duracao} />}
              <Campo label="Emitido em" valor={d.data} />
            </div>
            <div className="pt-3 border-t">
              <div className="text-xs text-muted-foreground mb-1">Descrição</div>
              <p className="text-sm whitespace-pre-wrap">{d.conteudo}</p>
            </div>
            {d.observacoes && (
              <div className="pt-3 border-t">
                <div className="text-xs text-muted-foreground mb-1">Observações</div>
                <p className="text-sm whitespace-pre-wrap">{d.observacoes}</p>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 border-t flex items-center gap-2 flex-wrap">
          <button type="button"
            disabled={index === 0}
            onClick={() => onIndex(index - 1)}
            className="p-2.5 rounded-xl border disabled:opacity-40"
            aria-label="Anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button type="button"
            disabled={index >= docs.length - 1}
            onClick={() => onIndex(index + 1)}
            className="p-2.5 rounded-xl border disabled:opacity-40"
            aria-label="Próximo"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="text-xs text-muted-foreground">
            {index + 1} de {docs.length}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button type="button"
              onClick={() => baixarDocTxt(d)}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-medium hover:bg-muted"
              title="Baixar em formato texto simples"
            >
              <FileText className="w-3.5 h-3.5" /> TXT
            </button>
            <button type="button"
              onClick={() => baixarDoc(d)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-primary-foreground text-sm font-semibold shadow-sm hover:opacity-90 transition"
              style={{ backgroundColor: "var(--accent)" }}
            >
              <Download className="w-4 h-4" /> Baixar PDF Timbrado
            </button>
          </div>
        </div>
      </div>
    </ModalBion>
  );
}

function Campo({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium">{valor}</div>
    </div>
  );
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/**
 * Data (meia-noite local) do rótulo do documento; `null` quando o rótulo
 * não é legível por completo (sem dia/mês/ano). M27: antes, data ilegível
 * virava "hoje" (e ano ausente virava o ano corrente), então documento
 * legado entrava nos filtros De/Até como atual e saltava para o topo das
 * ordenações — data desconhecida agora é explícita, nunca inventada.
 */
export function dataDoc(d: Documento): Date | null {
  const m = d.data.toLowerCase().match(/(\d{1,2})\s+([a-zç]{3})[a-zç]*\s*(\d{4})?/);
  if (!m || !m[3]) return null;
  const mes = MESES.indexOf(m[2]!.slice(0, 3));
  if (mes < 0) return null;
  return new Date(Number(m[3]), mes, Number(m[1]));
}

export function Receitas({ perfil }: { perfil: "paciente" | "medico" }) {
  const { documentosVisiveis: documentos, emitirDocumento, sessao, registrarAudit, pacientes, carregando } = useBion();
  const [aberto, setAberto] = useState(false);
  const [tipo, setTipo] = useState<"receita" | "atestado">("receita");
  const [pacienteDoc, setPacienteDoc] = useState("");
  const [titulo, setTitulo] = useState("");
  const [conteudo, setConteudo] = useState("");
  const [medicamento, setMedicamento] = useState("");
  const [controlado, setControlado] = useState(false);
  const [posologia, setPosologia] = useState("");
  const [duracao, setDuracao] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  // Emissão pendente de confirmação: o formulário só limpa e fecha quando o
  // documento emitido aparece de fato na lista (o store aplica o delta do
  // servidor). Em falha, o formulário fica intacto para tentar de novo —
  // o erro do servidor já vira toast no store.
  const [pendente, setPendente] = useState<{ titulo: string; idsAntes: string[] } | null>(null);
  const [emitindo, setEmitindo] = useState(false);

  // Contador de confirmações: o efeito mostra o aviso uma vez por confirmação.
  const [confirmacoes, setConfirmacoes] = useState(0);
  const avisadasRef = useRef(0);
  const [tituloConfirmado, setTituloConfirmado] = useState("");
  // Confirmação: o documento emitido apareceu na lista (delta do servidor).
  // Ajuste durante a renderização, sem efeito em cascata.
  if (pendente && documentos.some((d) => d.titulo === pendente.titulo && !pendente.idsAntes.includes(d.id))) {
    setTituloConfirmado(pendente.titulo);
    setPendente(null);
    setEmitindo(false);
    setPacienteDoc("");
    setTitulo("");
    setConteudo("");
    setMedicamento("");
    setControlado(false);
    setPosologia("");
    setDuracao("");
    setObservacoes("");
    setErros({});
    setAberto(false);
    setConfirmacoes((n) => n + 1);
  }
  useEffect(() => {
    if (confirmacoes === avisadasRef.current) return;
    avisadasRef.current = confirmacoes;
    toast.success("Documento emitido", { description: tituloConfirmado });
  }, [confirmacoes, tituloConfirmado]);

  // Se a confirmação demorar, libera o botão para tentar de novo (o
  // formulário continua intacto). A pendência segue valendo: se o documento
  // aparecer depois, a confirmação acima ainda limpa e fecha o formulário.
  useEffect(() => {
    if (!pendente || !emitindo) return;
    const t = setTimeout(() => {
      setEmitindo(false);
      setErros((e) => ({
        ...e,
        emissao: "Não foi possível confirmar a emissão. Verifique a mensagem do servidor e tente de novo.",
      }));
    }, 15000);
    return () => clearTimeout(t);
  }, [pendente, emitindo]);

  // filtros
  const [busca, setBusca] = useState("");
  const [fTipo, setFTipo] = useState<"todos" | "receita" | "atestado" | "exame">("todos");
  const [fMedico, setFMedico] = useState("todos");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [visualizando, setVisualizando] = useState<number | null>(null);
  const PAGINA = 5;
  const [limite, setLimite] = useState(PAGINA);

  const medicos = useMemo(() => Array.from(new Set(documentos.map((d) => d.medico))), [documentos]);

  // Reinicia a paginação quando os filtros mudam (ajuste de estado durante render,
  // padrão recomendado em vez de effect síncrono)
  const chaveFiltros = `${busca}|${fTipo}|${fMedico}|${de}|${ate}`;
  const [chaveAplicada, setChaveAplicada] = useState(chaveFiltros);
  if (chaveFiltros !== chaveAplicada) {
    setChaveAplicada(chaveFiltros);
    setLimite(PAGINA);
  }

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return documentos.filter((d) => {
      // A11: "exame" no filtro = pedido de exame (tipo atual e o legado).
      if (fTipo === "exame") {
        if (d.tipo !== "exame" && d.tipo !== "exame_solicitado") return false;
      } else if (fTipo !== "todos" && d.tipo !== fTipo) return false;
      if (fMedico !== "todos" && d.medico !== fMedico) return false;
      if (
        q &&
        ![d.titulo, d.conteudo, d.medicamento, d.observacoes, d.medico].some((v) =>
          v?.toLowerCase().includes(q),
        )
      )
        return false;
      const dt = dataDoc(d);
      if (de || ate) {
        // M27: sem data legível, o documento fica FORA do filtro de período
        // (explícito e seguro) — nunca "hoje" disfarçado.
        if (!dt) return false;
        if (de && dt < new Date(`${de}T00:00:00`)) return false;
        if (ate && dt > new Date(`${ate}T23:59:59`)) return false;
      }
      return true;
    });
  }, [documentos, busca, fTipo, fMedico, de, ate]);

  const visiveis = useMemo(() => filtrados.slice(0, limite), [filtrados, limite]);

  // B26: abertura ÚNICA do visualizador — corpo do documento e botão de
  // olho passam por aqui, então o DOCUMENTO_VISUALIZADO é registrado uma
  // única vez por abertura (antes o corpo abria sem registrar).
  // O índice é o da lista FILTRADA completa (visiveis é um prefixo dela).
  const abrirDoc = (d: (typeof filtrados)[number], indiceFiltrados: number) => {
    setVisualizando(indiceFiltrados);
    registrarAudit({
      acao: "DOCUMENTO_VISUALIZADO",
      categoria: "documento",
      severidade: "info",
      entidade: "documento",
      entidadeId: d.id,
      detalhes: `Visualização: ${d.titulo} (${d.tipo})`,
    });
  };

  const limpar = () => {
    setLimite(PAGINA);
    setBusca("");
    setFTipo("todos");
    setFMedico("todos");
    setDe("");
    setAte("");
  };
  const filtroAtivo = busca || fTipo !== "todos" || fMedico !== "todos" || de || ate;

  const salvar = () => {
    // Sem médico real na sessão, não se emite com nome inventado: o
    // formulário fica aberto e explica o problema (antes, caía no fallback
    // "Dra. Ana Ribeiro" para qualquer sessão não-médica).
    if (perfil === "medico" && sessao.role !== "medico") {
      toast.error("Só um médico pode emitir documentos.");
      return;
    }
    const e: Record<string, string> = {};
    if (perfil === "medico" && !pacienteDoc)
      e["pacienteDoc"] = "Selecione o paciente do documento.";
    if (titulo.trim().length < 3) e["titulo"] = "Informe um título com pelo menos 3 caracteres.";
    if (tipo === "receita" && medicamento.trim().length < 2)
      e["medicamento"] = "Informe o medicamento.";
    if (tipo === "receita" && posologia.trim().length < 3)
      e["posologia"] = "Informe a posologia (ex.: 1 comprimido ao dia).";
    if (duracao.trim().length < 1)
      e["duracao"] =
        tipo === "receita"
          ? "Informe a duração do tratamento."
          : "Informe o período de afastamento.";
    if (conteudo.trim().length < 10)
      e["conteudo"] = "Descreva o documento com pelo menos 10 caracteres.";
    if (observacoes.length > 500) e["observacoes"] = "Máximo de 500 caracteres.";
    setErros(e);
    if (Object.keys(e).length) return;

    const tituloCompleto = `${tipo === "receita" ? "Receita" : "Atestado"} — ${titulo.trim()}`;
    // Guarda a lista atual para reconhecer o documento novo quando ele
    // aparecer (o título sozinho poderia casar com um documento antigo).
    setPendente({ titulo: tituloCompleto, idsAntes: documentos.map((d) => d.id) });
    setEmitindo(true);
    setErros({});
    emitirDocumento({
      tipo,
      titulo: tituloCompleto,
      medico: sessao.nome,
      paciente: perfil === "medico" ? pacienteDoc : sessao.nome,
      conteudo: conteudo.trim(),
      ...(tipo === "receita"
        ? { medicamento: medicamento.trim(), posologia: posologia.trim(), controlado }
        : {}),
      duracao: duracao.trim(),
      ...(observacoes.trim() ? { observacoes: observacoes.trim() } : {}),
    });
    // NÃO limpa nem fecha aqui: a confirmação (useEffect acima) só roda
    // quando o documento aparece na lista. Em falha, tudo fica intacto.
  };

  return (
    <div className="max-w-3xl">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold">Receitas e atestados</h1>
          <p className="text-muted-foreground mt-1">
            {perfil === "medico"
              ? "Emita documentos para o paciente"
              : "Encontre, abra e baixe seus documentos"}
          </p>
        </div>
        {perfil === "medico" && (
          <button type="button"
            onClick={() => setAberto((v) => !v)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-primary-foreground font-medium"
            style={{ backgroundColor: "var(--accent)" }}
          >
            <Plus className="w-4 h-4" /> Emitir documento
          </button>
        )}
      </div>

      {aberto && (
        <div className="mt-6 bg-card border rounded-2xl p-5 space-y-3">
          <div className="flex gap-1 p-1 rounded-xl bg-muted w-fit">
            {(["receita", "atestado"] as const).map((t) => (
              <button type="button"
                key={t}
                onClick={() => {
                  setTipo(t);
                  if (t !== "receita") setControlado(false);
                }}
                className={`px-4 py-1.5 rounded-lg text-sm font-medium capitalize ${tipo === t ? "bg-card shadow-sm" : "text-muted-foreground"}`}
              >
                {t}
              </button>
            ))}
          </div>

          <Field label="Paciente" erro={erros["pacienteDoc"]}>
            <select
              aria-label="Paciente do documento"
              value={pacienteDoc}
              onChange={(e) => setPacienteDoc(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border bg-background"
            >
              <option value="">Selecione o paciente…</option>
              {pacientes.map((p) => (
                <option key={p.id} value={p.nome}>
                  {p.nome}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Título" erro={erros["titulo"]}>
            <input
                  aria-label="Título da receita"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              maxLength={80}
              placeholder={
                tipo === "receita" ? "Ex.: Losartana 50mg" : "Ex.: 2 dias de afastamento"
              }
              className="w-full px-4 py-3 rounded-xl border bg-background"
            />
          </Field>

          {tipo === "receita" && (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Medicamento" erro={erros["medicamento"]}>
                  <input
                    aria-label="Medicamento e dosagem"
                    value={medicamento}
                    onChange={(e) => setMedicamento(e.target.value)}
                    maxLength={80}
                    placeholder="Ex.: Losartana 50mg"
                    className="w-full px-4 py-3 rounded-xl border bg-background"
                  />
                </Field>
                <Field label="Posologia" erro={erros["posologia"]}>
                  <input
                    aria-label="Posologia (modo de usar)"
                    value={posologia}
                    onChange={(e) => setPosologia(e.target.value)}
                    maxLength={120}
                    placeholder="Ex.: 1 comprimido ao dia, pela manhã"
                    className="w-full px-4 py-3 rounded-xl border bg-background"
                  />
                </Field>
              </div>
              <label className="flex items-start gap-3 rounded-xl border bg-background px-4 py-3 cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Medicamento controlado"
                  checked={controlado}
                  onChange={(e) => setControlado(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0"
                />
                <span>
                  <span className="block text-sm font-medium">Medicamento controlado</span>
                  <span className="block text-xs text-muted-foreground mt-0.5">
                    Receitas de medicamentos controlados só podem ser renovadas numa
                    chamada com o médico, não pela renovação curta.
                  </span>
                </span>
              </label>
            </>
          )}

          <Field
            label={tipo === "receita" ? "Duração do tratamento" : "Período de afastamento"}
            erro={erros["duracao"]}
          >
            <input
                  aria-label="Duração"
              value={duracao}
              onChange={(e) => setDuracao(e.target.value)}
              maxLength={40}
              placeholder={tipo === "receita" ? "Ex.: 30 dias" : "Ex.: 2 dias"}
              className="w-full px-4 py-3 rounded-xl border bg-background"
            />
          </Field>

          <Field label="Descrição" erro={erros["conteudo"]}>
            <textarea
                  aria-label="Conteúdo da receita"
              value={conteudo}
              onChange={(e) => setConteudo(e.target.value)}
              rows={3}
              maxLength={800}
              placeholder="Orientações completas do documento..."
              className="w-full px-4 py-3 rounded-xl border bg-background"
            />
          </Field>

          <Field label="Observações (opcional)" erro={erros["observacoes"]}>
            <textarea
                  aria-label="Observações"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Ex.: retornar em 30 dias com exames."
              className="w-full px-4 py-3 rounded-xl border bg-background"
            />
          </Field>

          {erros["emissao"] && (
            <p role="alert" className="text-xs text-destructive">
              {erros["emissao"]}
            </p>
          )}
          <div className="flex gap-2 pt-1">
            <button type="button"
              onClick={salvar}
              disabled={emitindo}
              className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50"
            >
              {emitindo ? "Emitindo…" : "Emitir"}
            </button>
            <button type="button"
              onClick={() => {
                setAberto(false);
                setErros({});
                setPendente(null);
                setEmitindo(false);
              }}
              className="px-5 py-2.5 rounded-xl border font-medium"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Busca e filtros */}
      <div className="mt-6 bg-card border rounded-2xl p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
                  aria-label="Buscar"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            maxLength={80}
            placeholder="Buscar por medicamento, médico ou texto"
            className="w-full pl-10 pr-4 py-3 rounded-xl border bg-background"
          />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <select
            value={fTipo}
            onChange={(e) => setFTipo(e.target.value as typeof fTipo)}
            className="px-3 py-2.5 rounded-xl border bg-background text-sm"
          >
            <option value="todos">Todos os tipos</option>
            <option value="receita">Somente receitas</option>
            <option value="atestado">Somente atestados</option>
            <option value="exame">Somente pedidos de exame</option>
          </select>
          <select
            value={fMedico}
            onChange={(e) => setFMedico(e.target.value)}
            className="px-3 py-2.5 rounded-xl border bg-background text-sm"
          >
            <option value="todos">Todos os médicos</option>
            {medicos.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <label className="text-sm text-muted-foreground flex items-center gap-2">
            De
            <input
              type="date"
              value={de}
              onChange={(e) => setDe(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl border bg-background text-foreground"
            />
          </label>
          <label className="text-sm text-muted-foreground flex items-center gap-2">
            Até
            <input
              type="date"
              value={ate}
              onChange={(e) => setAte(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl border bg-background text-foreground"
            />
          </label>
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Exibindo {Math.min(limite, filtrados.length)} de {filtrados.length} documento(s)
          </span>
          {filtroAtivo ? (
            <button type="button" onClick={limpar} className="underline">
              Limpar filtros
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {/* M24: durante o bootstrap do store, lista vazia é carga — o
            "Nenhum documento" só aparece com a carga concluída. */}
        {carregando && documentos.length === 0 ? (
          <div className="bg-card border rounded-2xl p-4 text-sm text-muted-foreground" role="status" aria-live="polite">
            Carregando documentos…
          </div>
        ) : (
          filtrados.length === 0 && (
            <EstadoVazio
              titulo="Nenhum documento encontrado"
              descricao="Ajuste os filtros ou aguarde a emissão de receitas, atestados e pedidos de exame após a consulta."
            />
          )
        )}
        {visiveis.map((d, i) => {
          const Icon = iconeDocumento(d.tipo);
          return (
            <div key={d.id} className="bg-card border rounded-2xl p-4 flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl bg-primary-soft flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5 text-primary" />
              </div>
              <button type="button" onClick={() => abrirDoc(d, i)} className="flex-1 min-w-0 text-left">
                <div className="font-semibold">{d.titulo}</div>
                <p className="text-sm text-muted-foreground mt-0.5 line-clamp-2">{d.conteudo}</p>
                <div className="text-xs text-muted-foreground mt-1.5">
                  {d.medico} • {d.data}
                </div>
              </button>
              <div className="flex flex-col gap-1 shrink-0">
                <button type="button"
                  onClick={() => abrirDoc(d, i)}
                  className="p-2 rounded-lg hover:bg-muted"
                  title="Visualizar"
                >
                  <Eye className="w-4 h-4 text-muted-foreground" />
                </button>
                <button type="button"
                  onClick={() => {
                    baixarDoc(d);
                    registrarAudit({
                      acao: "DOCUMENTO_PDF_BAIXADO",
                      categoria: "documento",
                      severidade: "info",
                      entidade: "documento",
                      entidadeId: d.id,
                      detalhes: `Download PDF: ${d.titulo} (${d.tipo})`,
                    });
                  }}
                  className="p-2 rounded-lg hover:bg-muted"
                  title="Baixar"
                >
                  <Download className="w-4 h-4 text-muted-foreground" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {limite < filtrados.length && (
        <button type="button"
          onClick={() => setLimite((l) => l + PAGINA)}
          className="mt-4 w-full py-3 rounded-2xl border font-medium text-sm hover:bg-muted"
        >
          Carregar mais ({filtrados.length - limite} restantes)
        </button>
      )}

      {visualizando !== null && (
        <VisualizadorDoc
          docs={filtrados}
          index={visualizando}
          onIndex={setVisualizando}
          onClose={() => setVisualizando(null)}
        />
      )}
    </div>
  );
}

function Field({
  label,
  erro,
  children,
}: {
  label: string;
  erro?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="text-xs font-medium text-muted-foreground mb-1.5">{label}</div>
      {children}
      {erro && <div className="text-xs text-destructive mt-1">{erro}</div>}
    </div>
  );
}
