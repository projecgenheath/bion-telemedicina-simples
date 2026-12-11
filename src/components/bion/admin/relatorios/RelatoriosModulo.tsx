"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, CheckCircle2, ChevronRight, FileDown, FileText, Handshake, Info, Paperclip, Star, Stethoscope, TrendingUp, Users, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useBion, type Avaliacao, type Consulta } from "@/lib/bion-store";
import { TelaModulo } from "../ui/TelaModulo";
import { CardAdmin, KpiAdmin } from "../ui/CardAdmin";
import { ChipEstado } from "../ui/ChipEstado";
import { EstadoErro, EstadoVazio, Esqueleto } from "../ui/Estados";
import { SheetAdmin } from "../ui/SheetAdmin";
import { useDadosAdmin } from "../dados";
import { estadoConsulta } from "../rotulos";
import { hora, rotuloDia } from "../tempo";
import { useRecurso } from "../repasses/recurso";
import { exportarCsvRelatorio, exportarPdfRelatorio, type EntradaExportacao } from "./exportar";
import {
  FILTROS_RELATORIO_PADRAO,
  PERIODOS,
  chavePaciente,
  notaMedia,
  pacientesDoRecorte,
  rotuloMedico,
  textoFiltro,
  type DadosRelatorio,
  type FiltrosRelatorio,
} from "./relatorio";

type RespostaRelatorio = {
  completo: boolean;
  totalConsultas: number;
  totalAvaliacoes: number;
  dados: DadosRelatorio;
  consultas: Consulta[];
  avaliacoes: Avaliacao[];
  plataforma: { documentos: number; arquivos: number; consentimentos: number };
  opcoes: { esp: string[]; med: string[] };
};

type RespostaAquisicao = {
  periodo: string;
  linhas: {
    chave: string;
    rotulo: string;
    origem: string | null;
    midia: string | null;
    cadastros: number;
    pagos: number;
    receita: number;
    ultimoCadastro: number;
  }[];
  totalCadastros: number;
  totalPagos: number;
  totalReceita: number;
  truncado: boolean;
};

type Drill = null | "consultas" | "concluidas" | "canceladas" | "avaliacoes" | "pacientes";
const TITULO_DRILL: Record<Exclude<Drill, null>, string> = {
  consultas: "Consultas do recorte",
  concluidas: "Consultas concluídas",
  canceladas: "Consultas canceladas",
  avaliacoes: "Avaliações do recorte",
  pacientes: "Pacientes com consulta",
};
const PAGINA = 50;

/**
 * Relatórios do admin (Torre BION): tudo o que a tela antiga tinha —
 * filtros (período, especialidade, médico), indicadores com detalhe por
 * trás de cada número, documentos/arquivos/consentimentos, especialidades,
 * desempenho por médico, avaliações recentes e as exportações CSV/PDF com a
 * mesma lógica (e o mesmo registro na auditoria). Os números vêm do banco,
 * não da carga de 500 do navegador.
 */
export function RelatoriosModulo() {
  const router = useRouter();
  const { registrarAudit } = useBion();
  const { agora, atualizar, atualizando, erroAtualizar } = useDadosAdmin();
  const [filtros, setFiltros] = useState<FiltrosRelatorio>(FILTROS_RELATORIO_PADRAO);
  const [drill, setDrill] = useState<Drill>(null);
  const consultaUrl = `/api/admin/relatorios?periodo=${encodeURIComponent(filtros.periodo)}&especialidade=${encodeURIComponent(filtros.especialidade)}&medico=${encodeURIComponent(filtros.medico)}`;
  const rec = useRecurso<RespostaRelatorio>(consultaUrl);
  const aquisicao = useRecurso<RespostaAquisicao>(
    `/api/admin/aquisicao?periodo=${encodeURIComponent(filtros.periodo)}`,
  );
  const resp = rec.dados;
  const consultasFiltradas = resp?.consultas ?? [];
  const avaliacoesFiltradas = resp?.avaliacoes ?? [];
  const dados = resp?.dados;
  const opcoes = resp?.opcoes ?? { esp: [], med: [] };
  const filtroTexto = textoFiltro(filtros);
  const maxEsp = Math.max(1, ...(dados?.especialidades ?? []).map(([, n]) => n));
  const padrao = filtros.periodo === "todos" && filtros.especialidade === "todas" && filtros.medico === "todos";
  const aviso =
    resp && !resp.completo
      ? `A lista está cortada: ${resp.consultas.length.toLocaleString("pt-BR")} de ${resp.totalConsultas.toLocaleString("pt-BR")} consultas e ${resp.avaliacoes.length.toLocaleString("pt-BR")} de ${resp.totalAvaliacoes.toLocaleString("pt-BR")} avaliações. Os indicadores são do banco inteiro.`
      : undefined;

  const mudar = (f: Partial<FiltrosRelatorio>) => setFiltros((x) => ({ ...x, ...f }));
  const limpar = () => {
    const antes = filtros;
    setFiltros(FILTROS_RELATORIO_PADRAO);
    toast("Filtros limpos", { action: { label: "Desfazer", onClick: () => setFiltros(antes) }, duration: 5000 });
  };

  const entrada: EntradaExportacao | null = resp && dados
    ? {
        filtroTexto,
        dados,
        consultas: consultasFiltradas,
        avaliacoes: avaliacoesFiltradas,
        documentos: resp.plataforma.documentos,
        arquivos: resp.plataforma.arquivos,
        consentimentos: resp.plataforma.consentimentos,
        aviso,
      }
    : null;
  const exportarCsv = () => {
    if (!entrada) return;
    exportarCsvRelatorio(entrada, registrarAudit);
    toast.success(aviso ? "Relatório CSV gerado. A lista está cortada e o arquivo avisa." : "Relatório CSV gerado.");
  };
  const exportarPdf = () => {
    if (!entrada) return;
    const paginas = exportarPdfRelatorio(entrada, registrarAudit);
    toast.success(`Relatório PDF gerado (${paginas} ${paginas === 1 ? "página" : "páginas"}).${aviso ? " A lista está cortada e o arquivo avisa." : ""}`);
  };
  const recarregar = () => {
    void atualizar();
    rec.recarregar();
  };

  return (
    <TelaModulo
      titulo="Relatórios"
      icone={TrendingUp}
      subtitulo="Indicadores em tempo real. Toque num número para ver o que há por trás dele."
      onAtualizar={recarregar}
      atualizando={atualizando || rec.carregando}
      erroAtualizar={erroAtualizar}
      onTentarDeNovo={recarregar}
      acoes={<BotoesExportar onCsv={exportarCsv} onPdf={exportarPdf} className="hidden sm:flex" disabled={!entrada} />}
      ferramentas={
        <div className="ba-animar space-y-2 w-full">
          <BotoesExportar onCsv={exportarCsv} onPdf={exportarPdf} className="grid grid-cols-2 sm:hidden" disabled={!entrada} />
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Período" className="ba-abas max-w-full">
              {PERIODOS.map((p) => (
                <button key={p.k} type="button" aria-pressed={filtros.periodo === p.k} onClick={() => mudar({ periodo: p.k })} className="ba-aba">
                  {p.label}
                </button>
              ))}
            </div>
            {!padrao ? (
              <button type="button" onClick={limpar} className="ba-botao ba-botao-secundario !min-h-9 !px-3 !text-xs">
                Limpar filtros
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex gap-2">
            <label className="block min-w-0 lg:min-w-64">
              <span className="sr-only">Especialidade</span>
              <select value={filtros.especialidade} onChange={(e) => mudar({ especialidade: e.target.value })} className="ba-entrada w-full" aria-label="Especialidade">
                <option value="todas">Todas as especialidades</option>
                {opcoes.esp.map((e) => (
                  <option key={e} value={e}>
                    {e}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 lg:min-w-64">
              <span className="sr-only">Médico</span>
              <select value={filtros.medico} onChange={(e) => mudar({ medico: e.target.value })} className="ba-entrada w-full" aria-label="Médico">
                <option value="todos">Todos os médicos</option>
                {opcoes.med.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm ba-texto-2" aria-live="polite">
          {filtroTexto}
        </p>

        {rec.erro && !resp ? (
          <EstadoErro titulo="Não foi possível calcular o relatório" mensagem={rec.erro} onTentar={rec.recarregar} />
        ) : !resp || !dados ? (
          <Esqueleto variante="kpis" quantidade={5} rotulo="Calculando o relatório no servidor…" />
        ) : (
        <>
        {aviso ? (
          <div className="ba-aviso" data-tom="atencao" role="status">
            <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <p>{aviso}</p>
          </div>
        ) : null}

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <KpiAdmin rotulo="Consultas" icone={CalendarCheck} valor={dados.total} detalhe={`${dados.concluidas} concluída(s)`} onAbrir={() => setDrill("consultas")} denso />
          <KpiAdmin rotulo="Concluídas" icone={CheckCircle2} valor={dados.concluidas} tom={dados.concluidas ? "ok" : undefined} detalhe="consultas realizadas" onAbrir={() => setDrill("concluidas")} denso />
          <KpiAdmin
            rotulo="Cancelamento"
            icone={XCircle}
            valor={`${dados.taxaCancelamento}%`}
            tom={dados.canceladas ? "critico" : undefined}
            detalhe={`${dados.canceladas} cancelada(s)`}
            onAbrir={() => setDrill("canceladas")}
            denso
          />
          <KpiAdmin
            rotulo="Satisfação"
            icone={Star}
            valor={dados.media ? virgula(dados.media.toFixed(1)) : "—"}
            detalhe={`${avaliacoesFiltradas.length} avaliação(ões)`}
            onAbrir={() => setDrill("avaliacoes")}
            denso
          />
          <KpiAdmin rotulo="Pacientes ativos" icone={Users} valor={dados.pacientes} detalhe="com consulta registrada" onAbrir={() => setDrill("pacientes")} denso className="col-span-2 lg:col-span-1" />
        </div>

        <CardAdmin titulo="Aquisição (medição de anúncios)" icone={TrendingUp} denso>
          {aquisicao.dados ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <Previa rotulo="Cadastros" valor={aquisicao.dados.totalCadastros} />
                <Previa rotulo="Já pagaram" valor={aquisicao.dados.totalPagos} />
                <Previa rotulo="Receita" valor={reais(aquisicao.dados.totalReceita)} />
                <Previa
                  rotulo="Conversão"
                  valor={`${aquisicao.dados.totalCadastros ? Math.round((aquisicao.dados.totalPagos / aquisicao.dados.totalCadastros) * 100) : 0}%`}
                />
              </div>
              {aquisicao.dados.linhas.length === 0 ? (
                <p className="text-sm ba-texto-2 mt-3">
                  Sem cadastros com origem de campanha neste período. A origem só é gravada depois
                  que o paciente aceita a medição no aviso de cookies.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-[color:var(--ba-borda)]" aria-label="Cadastros por campanha">
                  {aquisicao.dados.linhas.slice(0, 8).map((l) => (
                    <li key={l.chave} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 truncate font-semibold" title={l.rotulo}>
                        {l.rotulo}
                      </span>
                      <span className="shrink-0 tabular-nums ba-texto-2">
                        {l.cadastros} cad. · {l.pagos} pag. · {reais(l.receita)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs ba-texto-3 mt-3">
                Atribuição pelo último clique de campanha (ou primeiro toque, quando não houve
                clique). Inclui só quem aceitou a medição; nenhum dado de saúde vai para a Meta.
                {aquisicao.dados.truncado ? " A lista está no teto de 5.000 cadastros." : ""}
              </p>
            </>
          ) : aquisicao.erro ? (
            <p className="text-sm ba-texto-2" role="alert">
              Não foi possível carregar a aquisição agora. {aquisicao.erro}
            </p>
          ) : (
            <p className="text-sm ba-texto-2">Carregando a aquisição…</p>
          )}
        </CardAdmin>

        <CardAdmin titulo="Registros da plataforma" icone={FileText} denso>
          <ul className="grid grid-cols-3 gap-2 text-center">
            <Registro icone={FileText} valor={resp.plataforma.documentos} rotulo="Documentos emitidos" detalhe="receitas e atestados" />
            <Registro icone={Paperclip} valor={resp.plataforma.arquivos} rotulo="Arquivos trocados" detalhe="exames e anexos" />
            <Registro icone={Handshake} valor={resp.plataforma.consentimentos} rotulo="Consentimentos" detalhe="acessos ao PDF" />
          </ul>
          <p className="text-xs ba-texto-3 mt-3">Documentos, arquivos e consentimentos são o total da plataforma — os filtros acima não se aplicam a estes três.</p>
        </CardAdmin>

        <div className="grid gap-3 lg:grid-cols-2">
          <CardAdmin titulo="Consultas por especialidade" icone={Stethoscope}>
            {dados.especialidades.length === 0 ? (
              <p className="text-sm ba-texto-2">Sem dados para os filtros atuais.</p>
            ) : (
              <ul className="space-y-1">
                {dados.especialidades.map(([esp, n]) => (
                  <li key={esp}>
                    <button
                      type="button"
                      onClick={() => {
                        mudar({ especialidade: esp });
                        setDrill("consultas");
                      }}
                      className="w-full text-left rounded-xl px-2 py-1.5 hover:bg-[color:color-mix(in_srgb,var(--ba-sinal)_8%,transparent)]"
                      aria-label={`${esp}: ${n} consultas. Filtrar e ver`}
                    >
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="font-bold min-w-0 leading-snug">{esp}</span>
                        <span className="ba-texto-2 tabular-nums shrink-0">
                          {n} · {Math.round((n / Math.max(1, dados.total)) * 100)}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full mt-1" style={{ background: "color-mix(in srgb, var(--ba-texto) 10%, transparent)" }} aria-hidden>
                        <div className="h-full rounded-full" style={{ width: `${(n / maxEsp) * 100}%`, background: "var(--ba-sinal)" }} />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardAdmin>

          <CardAdmin titulo="Desempenho por médico" icone={Users}>
            {dados.medicos.length === 0 ? (
              <p className="text-sm ba-texto-2">Sem dados para os filtros atuais.</p>
            ) : (
              <ul className="divide-y divide-[color:var(--ba-borda)]">
                {dados.medicos.map((v) => {
                  const rotulo = rotuloMedico(v, dados.medicos);
                  return (
                  <li key={v.chave}>
                    <button
                      type="button"
                      onClick={() => {
                        mudar({ medico: v.nome });
                        setDrill("consultas");
                      }}
                      className="w-full flex items-center gap-3 py-2 text-left"
                      aria-label={`${rotulo}: ${v.total} consultas, nota ${virgula(notaMedia(v))}. Filtrar e ver`}
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold leading-snug">{rotulo}</p>
                        <p className="text-xs ba-texto-2">{v.total} consulta(s)</p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-sm font-bold tabular-nums shrink-0">
                        <Star className="w-4 h-4" style={{ color: v.n ? "var(--ba-atencao)" : "var(--ba-texto-3)", fill: v.n ? "currentColor" : "none" }} aria-hidden />
                        {virgula(notaMedia(v))}
                      </span>
                      <ChevronRight className="w-4 h-4 ba-texto-3 shrink-0" aria-hidden />
                    </button>
                  </li>
                  );
                })}
              </ul>
            )}
          </CardAdmin>

          <CardAdmin titulo="Avaliações recentes" icone={Star}>
            {avaliacoesFiltradas.length === 0 ? (
              <p className="text-sm ba-texto-2">Nenhuma avaliação no período.</p>
            ) : (
              <ul className="space-y-2">
                {avaliacoesFiltradas.slice(0, 8).map((a) => (
                  <li key={a.id}>
                    <ItemAvaliacao a={a} agora={agora} />
                  </li>
                ))}
              </ul>
            )}
          </CardAdmin>

          <CardAdmin titulo="Exportar relatório" icone={FileDown} tom="sinal">
            <p className="text-sm">O PDF e o CSV levam exatamente o recorte desta tela:</p>
            <p className="text-xs ba-texto-2 mt-1 break-words">{filtroTexto}</p>
            <ul className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <Previa rotulo="Indicadores" valor="5 + 3" />
              <Previa rotulo="Especialidades" valor={dados.especialidades.length} />
              <Previa rotulo="Médicos" valor={dados.medicos.length} />
              <Previa rotulo="Avaliações" valor={avaliacoesFiltradas.length} />
              <Previa rotulo="Consultas (só no CSV)" valor={consultasFiltradas.length} />
            </ul>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={exportarCsv} className="ba-botao ba-botao-secundario">
                <FileDown className="w-4 h-4" aria-hidden /> Baixar CSV
              </button>
              <button type="button" onClick={exportarPdf} className="ba-botao ba-botao-primario">
                <FileDown className="w-4 h-4" aria-hidden /> Gerar PDF
              </button>
            </div>
            <p className="text-xs ba-texto-3 mt-2">Cada exportação fica registrada na Auditoria.</p>
          </CardAdmin>
        </div>
        </>
        )}
      </div>

      <DetalheDrill
        drill={drill}
        onFechar={() => setDrill(null)}
        consultas={consultasFiltradas}
        avaliacoes={avaliacoesFiltradas}
        agora={agora}
        filtroTexto={aviso ? `${filtroTexto} · lista parcial` : filtroTexto}
        onAbrirConsulta={(c) => router.push(`/admin-agendamentos?consulta=${encodeURIComponent(c.id)}`)}
        onAbrirMedico={(id) => router.push(`/admin-medicos?medico=${encodeURIComponent(id)}`)}
      />
    </TelaModulo>
  );
}

/** Nota com vírgula na tela (o PDF/CSV mantêm o formato antigo). */
const virgula = (s: string) => s.replace(".", ",");
const reais = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

function BotoesExportar({ onCsv, onPdf, className, disabled = false }: { onCsv: () => void; onPdf: () => void; className: string; disabled?: boolean }) {
  return (
    <div className={`gap-2 ${className}`}>
      <button type="button" onClick={onCsv} disabled={disabled} className="ba-botao ba-botao-secundario !min-h-11 !px-3" aria-label="Exportar relatório em CSV">
        <FileDown className="w-4 h-4" aria-hidden /> CSV
      </button>
      <button type="button" onClick={onPdf} disabled={disabled} className="ba-botao ba-botao-primario !min-h-11 !px-3" aria-label="Gerar relatório em PDF">
        <FileDown className="w-4 h-4" aria-hidden /> PDF
      </button>
    </div>
  );
}

function Registro({ icone: Ic, valor, rotulo, detalhe }: { icone: typeof FileText; valor: number; rotulo: string; detalhe: string }) {
  return (
    <li className="min-w-0">
      <Ic className="w-4 h-4 mx-auto ba-texto-3" aria-hidden />
      <p className="ba-numero text-2xl mt-1">{valor}</p>
      <p className="text-xs font-bold leading-tight break-words">{rotulo}</p>
      <p className="text-[11px] ba-texto-3 leading-tight hidden sm:block">{detalhe}</p>
    </li>
  );
}

function Previa({ rotulo, valor }: { rotulo: string; valor: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-2 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, var(--ba-texto) 5%, transparent)" }}>
      <span className="ba-texto-2 text-xs">{rotulo}</span>
      <b className="tabular-nums">{valor}</b>
    </li>
  );
}

function quandoAvaliacao(a: Avaliacao, agora: number) {
  return Number.isFinite(a.ts) && a.ts > 0 ? `${rotuloDia(a.ts, agora)} às ${hora(a.ts)}` : a.quando;
}

function ItemAvaliacao({ a, agora }: { a: Avaliacao; agora: number }) {
  return (
    <div className="ba-card" data-denso="true">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-0.5" role="img" aria-label={`Nota ${a.nota} de 5`}>
          {Array.from({ length: 5 }).map((_, i) => (
            <Star key={i} className="w-3.5 h-3.5" style={{ color: i < a.nota ? "var(--ba-atencao)" : "var(--ba-texto-3)", fill: i < a.nota ? "currentColor" : "none" }} aria-hidden />
          ))}
        </span>
        <span className="text-xs ba-texto-3 shrink-0">{quandoAvaliacao(a, agora)}</span>
      </div>
      <p className="text-sm font-bold mt-1 break-words">
        {a.medico} · <span className="font-normal ba-texto-2">{a.especialidade}</span>
      </p>
      <p className="text-xs ba-texto-2">{a.paciente}</p>
      {a.comentario ? <p className="text-sm mt-1 break-words">“{a.comentario}”</p> : null}
    </div>
  );
}

function DetalheDrill({
  drill,
  onFechar,
  consultas,
  avaliacoes,
  agora,
  filtroTexto,
  onAbrirConsulta,
  onAbrirMedico,
}: {
  drill: Drill;
  onFechar: () => void;
  consultas: Consulta[];
  avaliacoes: Avaliacao[];
  agora: number;
  filtroTexto: string;
  onAbrirConsulta: (c: Consulta) => void;
  onAbrirMedico: (id: string) => void;
}) {
  const [limite, setLimite] = useState(PAGINA);
  const [drillAntes, setDrillAntes] = useState(drill);
  // Paciente escolhido dentro do drill "pacientes": mostra as consultas dele.
  // Guarda a chave (id), não o nome: homônimos são pessoas diferentes.
  const [pacienteFiltro, setPacienteFiltro] = useState<{ chave: string; nome: string } | null>(null);
  if (drill !== drillAntes) {
    setDrillAntes(drill);
    setLimite(PAGINA);
    setPacienteFiltro(null);
  }
  const lista =
    drill === "consultas"
      ? consultas
      : drill === "concluidas"
        ? consultas.filter((c) => c.status === "concluida")
        : drill === "canceladas"
          ? consultas.filter((c) => c.status === "cancelada")
          : [];
  const ordenada = [...lista].sort((a, b) => b.ts - a.ts);
  const pacientes = drill === "pacientes" ? pacientesDoRecorte(consultas) : [];
  const consultasPaciente = pacienteFiltro
    ? [...consultas].filter((c) => chavePaciente(c) === pacienteFiltro.chave).sort((a, b) => b.ts - a.ts)
    : [];
  const total = pacienteFiltro
    ? consultasPaciente.length
    : drill === "avaliacoes"
      ? avaliacoes.length
      : drill === "pacientes"
        ? pacientes.length
        : ordenada.length;

  return (
    <SheetAdmin aberto={drill !== null} onFechar={onFechar} titulo={pacienteFiltro?.nome ?? (drill ? TITULO_DRILL[drill] : "Detalhe")} descricao={`${total} ${total === 1 ? "registro" : "registros"} · ${filtroTexto}`}>
      {total === 0 ? (
        <EstadoVazio titulo="Nenhum registro para os filtros atuais" texto="Mude o período, a especialidade ou o médico." />
      ) : pacienteFiltro ? (
        <div className="space-y-2">
          <button type="button" onClick={() => setPacienteFiltro(null)} className="ba-botao ba-botao-secundario w-full">
            Voltar para a lista de pacientes
          </button>
          <ul className="space-y-2">
            {consultasPaciente.slice(0, limite).map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onAbrirConsulta(c)} className="ba-card" data-denso="true" data-tom={estadoConsulta(c.status).tom} aria-label={`${c.paciente}, ${c.especialidade}, ${rotuloDia(c.ts, agora)} às ${hora(c.ts)}. Abrir em Agendamentos`}>
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold break-words">
                        {c.paciente} · <span className="font-normal ba-texto-2">{c.especialidade}</span>
                      </p>
                      <p className="text-xs ba-texto-2 break-words">
                        {c.medico} · {rotuloDia(c.ts, agora)} às {hora(c.ts)}
                      </p>
                    </div>
                    <ChipEstado estado={estadoConsulta(c.status)} className="shrink-0" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : drill === "avaliacoes" ? (
        <ul className="space-y-2">
          {avaliacoes.slice(0, limite).map((a) => (
            <li key={a.id}>
              {a.medicoId ? (
                <button
                  type="button"
                  onClick={() => onAbrirMedico(a.medicoId as string)}
                  className="ba-card w-full text-left"
                  data-denso="true"
                  aria-label={`Avaliação de ${a.medico}. Abrir ficha do médico`}
                >
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <ItemAvaliacao a={a} agora={agora} />
                    </div>
                    <ChevronRight className="w-4 h-4 ba-texto-3 shrink-0" aria-hidden />
                  </div>
                </button>
              ) : (
                <ItemAvaliacao a={a} agora={agora} />
              )}
            </li>
          ))}
        </ul>
      ) : drill === "pacientes" ? (
        <ul className="space-y-2">
          {pacientes.slice(0, limite).map((p) => (
            <li key={p.chave}>
              {/* O subtítulo promete "toque para ver": a linha abre as consultas do paciente. */}
              <button
                type="button"
                onClick={() => setPacienteFiltro({ chave: p.chave, nome: p.nome })}
                className="ba-card w-full flex items-center justify-between gap-3 text-left"
                data-denso="true"
                aria-label={`${p.nome}: ver consultas`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold break-words">{p.nome}</p>
                  <p className="text-xs ba-texto-2">Última: {rotuloDia(p.ultima, agora)} às {hora(p.ultima)}</p>
                </div>
                <span className="flex items-center gap-1 shrink-0">
                  <span className="text-sm font-bold tabular-nums">
                    {p.consultas} {p.consultas === 1 ? "consulta" : "consultas"}
                  </span>
                  <ChevronRight className="w-4 h-4 ba-texto-3" aria-hidden />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="space-y-2">
          {ordenada.slice(0, limite).map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onAbrirConsulta(c)} className="ba-card" data-denso="true" data-tom={estadoConsulta(c.status).tom} aria-label={`${c.paciente}, ${c.especialidade}, ${rotuloDia(c.ts, agora)} às ${hora(c.ts)}. Abrir em Agendamentos`}>
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold break-words">
                      {c.paciente} · <span className="font-normal ba-texto-2">{c.especialidade}</span>
                    </p>
                    <p className="text-xs ba-texto-2 break-words">
                      {c.medico} · {rotuloDia(c.ts, agora)} às {hora(c.ts)}
                    </p>
                  </div>
                  <ChipEstado estado={estadoConsulta(c.status)} className="shrink-0" />
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {total > limite ? (
        <button type="button" onClick={() => setLimite((l) => l + PAGINA)} className="ba-botao ba-botao-secundario w-full mt-3">
          Mostrar mais {Math.min(PAGINA, total - limite)}
        </button>
      ) : null}
    </SheetAdmin>
  );
}
