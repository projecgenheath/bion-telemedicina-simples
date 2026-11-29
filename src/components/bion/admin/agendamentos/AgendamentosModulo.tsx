"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarDays, CalendarX2, Info, ListFilter, Pencil } from "lucide-react";
import { useBion, type Consulta } from "@/lib/bion-store";
import { CampoBusca } from "../ui/CampoBusca";
import { TelaModulo } from "../ui/TelaModulo";
import { TabelaAdmin, type ColunaAdmin } from "../ui/TabelaAdmin";
import { CardDeslizavel } from "../ui/CardDeslizavel";
import { ChipEstado } from "../ui/ChipEstado";
import { EstadoVazio } from "../ui/Estados";
import { SheetAdmin } from "../ui/SheetAdmin";
import { useLargo } from "../ui/preferencias";
import { useDadosAdmin } from "../dados";
import { estadoConsulta } from "../rotulos";
import { brl, hora as horaDe, rotuloDia } from "../tempo";
import { centavosDoValor } from "../metricas";
import { DetalheConsulta } from "./DetalheConsulta";
import { ReembolsosPainel } from "./ReembolsosPainel";
import { ROTULO_TIPO_ATENDIMENTO, STATUS_FILTRO, TIPO_FILTRO, agruparPorDia, chipsConsulta, filtrarConsultas, filtrosDaUrl, podeCancelar, resumoAgenda, urlAgenda, type Filtros, type Periodo } from "./agenda";

type Aba = "agenda" | "reembolsos";
const PAGINA = 60;
/** O bootstrap do admin traz no máximo 500 consultas (dados.ts). */
const LIMITE_BOOTSTRAP = 500;
const PERIODOS: { id: Periodo; rotulo: string }[] = [
  { id: "hoje", rotulo: "Hoje" },
  { id: "proximas", rotulo: "Próximas" },
  { id: "passadas", rotulo: "Passadas" },
  { id: "todas", rotulo: "Todas" },
];

/**
 * Agendamentos do admin (Torre BION): agenda real do app (linha do tempo no
 * celular, tabela no desktop), editar/remarcar com médico por id e horários
 * livres, cancelar com confirmação e a aba de pedidos de reembolso.
 * O estado da tela mora na URL (?aba=reembolsos, ?consulta=ID, &acao=desfecho,
 * ?busca=&status=&pago=&tipo=&medico=&periodo=): recarregar mantém os filtros
 * e o Voltar do navegador fecha o detalhe ou desfaz o último filtro.
 * A URL é escrita com a History API nativa, sem ida ao servidor.
 */
export function AgendamentosModulo() {
  const params = useSearchParams();
  const { consultas, medicos } = useBion();
  const { agora, atualizar, atualizando, erroAtualizar, reembolsos } = useDadosAdmin();
  const largo = useLargo();
  const aba: Aba = params.get("aba") === "reembolsos" ? "reembolsos" : "agenda";
  const idAberto = params.get("consulta");
  // ?acao=desfecho (vindo da Fila "Sem desfecho") abre direto o "Corrigir
  // desfecho" — mas só para a consulta que veio junto no mesmo link. Guardar
  // o par (id + ação) evita abrir o desfecho da consulta anterior enquanto o
  // router.replace da próxima navegação ainda não concluiu.
  const acaoNaUrl: "desfecho" | null = params.get("acao") === "desfecho" ? "desfecho" : null;
  const acaoConsulta = acaoNaUrl ? params.get("consulta") : null;
  const [acaoId, setAcaoId] = useState<string | null>(acaoConsulta);
  const [acaoUrlVista, setAcaoUrlVista] = useState<string | null>(acaoConsulta);
  // Ação nova chegou pela URL (link da Fila com a tela já montada): adota no
  // render, o padrão do React para "estado derivado de prop que mudou".
  if (acaoConsulta !== acaoUrlVista) {
    setAcaoUrlVista(acaoConsulta);
    setAcaoId(acaoConsulta);
  }
  const [modoEscolhido, setModoInicial] = useState<"detalhe" | "editar" | "cancelar">("detalhe");
  const modoInicial = acaoId && acaoId === idAberto ? "desfecho" : modoEscolhido;
  // Filtros também vêm da URL. Igualam-se por urlAgenda (mesmos filtros =
  // mesma chave), então trocar só o detalhe não mexe nos filtros.
  const filtrosUrl = filtrosDaUrl(params);
  const chaveDaUrl = urlAgenda(filtrosUrl);
  const [filtros, setFiltros] = useState<Filtros>(filtrosUrl);
  const [chaveVista, setChaveVista] = useState(chaveDaUrl);
  const [limite, setLimite] = useState(PAGINA);
  if (chaveDaUrl !== chaveVista) {
    setChaveVista(chaveDaUrl);
    setFiltros(filtrosUrl);
    setLimite(PAGINA);
  }

  /** Escreve o estado na URL sem pedir nada ao servidor. */
  const escreverUrl = (
    prox: { aba?: Aba; consulta?: string | null; filtros?: Filtros; acao?: "desfecho" | null },
    modo: "push" | "replace",
  ) => {
    const destino = urlAgenda(prox.filtros ?? filtros, {
      aba: prox.aba ?? aba,
      consulta: prox.consulta === undefined ? idAberto : prox.consulta,
      acao: prox.acao !== undefined ? prox.acao : prox.consulta === undefined ? acaoNaUrl : null,
    });
    window.history[modo === "push" ? "pushState" : "replaceState"](null, "", destino);
  };
  // `abrir` empilha uma entrada de histórico; fechar precisa consumi-la. Com
  // replaceState, a entrada do detalhe ficava no lugar e o Voltar seguinte caía
  // numa URL idêntica: a tela não mudava e o Voltar parecia travado.
  const detalheEmpilhado = useRef(false);

  const abrir = (c: Consulta, modo: "detalhe" | "editar" | "cancelar" = "detalhe") => {
    // Escolha explícita na lista: a ação que veio da URL não vale mais.
    setAcaoId(null);
    setModoInicial(modo);
    // push: o Voltar do navegador fecha o detalhe em vez de sair da tela.
    detalheEmpilhado.current = true;
    escreverUrl({ consulta: c.id, acao: null }, "push");
  };
  const fecharDetalhe = () => {
    setAcaoId(null);
    if (detalheEmpilhado.current) {
      // Volta de verdade, consumindo a entrada empilhada.
      detalheEmpilhado.current = false;
      window.history.back();
      return;
    }
    escreverUrl({ consulta: null, acao: null }, "replace");
  };
  const irParaAba = (nova: Aba) => {
    escreverUrl({ aba: nova, consulta: null, acao: null }, "push");
  };
  const mudarFiltro = (f: Partial<Filtros>) => {
    const proximos = { ...filtros, ...f };
    setFiltros(proximos);
    setLimite(PAGINA);
    // Digitar na busca não cria uma entrada por letra; trocar um seletor cria,
    // para o Voltar devolver o filtro anterior.
    const soBusca = Object.keys(f).length === 1 && f.busca !== undefined;
    escreverUrl({ filtros: proximos }, soBusca ? "replace" : "push");
  };

  const lista = useMemo(() => filtrarConsultas(consultas, filtros, agora), [consultas, filtros, agora]);
  const resumo = useMemo(() => resumoAgenda(consultas, agora), [consultas, agora]);
  const visiveis = lista.slice(0, limite);
  const medicosOrdenados = useMemo(() => [...medicos].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")), [medicos]);
  const emAnalise = reembolsos.dados?.total ?? 0;

  const teclaAbas = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const nova: Aba = aba === "agenda" ? "reembolsos" : "agenda";
    irParaAba(nova);
    document.getElementById(`aba-${nova}`)?.focus();
  };

  return (
    <TelaModulo
      titulo="Agendamentos"
      icone={CalendarDays}
      subtitulo={`${resumo.hoje} ${resumo.hoje === 1 ? "consulta" : "consultas"} hoje · ${resumo.total} carregadas`}
      onAtualizar={() => void atualizar()}
      atualizando={atualizando}
      erroAtualizar={erroAtualizar}
      onTentarDeNovo={() => void atualizar()}
      ferramentas={
        <div className="ba-animar space-y-3">
          <div role="tablist" aria-label="Agendamentos" className="ba-abas" onKeyDown={teclaAbas}>
            {(["agenda", "reembolsos"] as Aba[]).map((a) => (
              <button
                key={a}
                id={`aba-${a}`}
                type="button"
                role="tab"
                aria-selected={aba === a}
                aria-controls={aba === a ? `painel-${a}` : undefined}
                tabIndex={aba === a ? 0 : -1}
                onClick={() => irParaAba(a)}
                className="ba-aba"
              >
                {a === "agenda" ? "Agenda" : "Reembolsos"}
                {a === "reembolsos" && emAnalise ? <span className="ml-1 tabular-nums opacity-80">· {emAnalise}</span> : null}
              </button>
            ))}
          </div>
          {aba === "agenda" ? (
            <BarraFiltros filtros={filtros} onMudar={mudarFiltro} medicos={medicosOrdenados} />
          ) : null}
        </div>
      }
    >
      <div role="tabpanel" id={`painel-${aba}`} aria-labelledby={`aba-${aba}`} className="mt-4 space-y-4">
        {aba === "reembolsos" ? (
          <ReembolsosPainel agora={agora} onMudou={() => void atualizar()} />
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 lg:gap-3" role="list" aria-label="Resumo da agenda">
              {/* Escopos rotulados: "Hoje" é só o dia de hoje (sem canceladas);
                  os demais somam TODAS as consultas carregadas, de qualquer
                  data — sem o "(total)", a fileira lia tudo como "de hoje". */}
              <Kpi rotulo="Hoje" valor={resumo.hoje} tom="sinal" titulo="Só as consultas de hoje, sem as canceladas" />
              <Kpi rotulo="Confirmadas (total)" valor={resumo.confirmadas} tom="ok" titulo="Todas as carregadas, de qualquer data" />
              <Kpi rotulo="Aguardando (total)" valor={resumo.aguardando} tom={resumo.aguardando ? "atencao" : undefined} titulo="Aguardando reagendamento — todas as carregadas, de qualquer data" />
              <Kpi rotulo="Concluídas (total)" valor={resumo.concluidas} titulo="Todas as carregadas, de qualquer data" />
              <Kpi rotulo="Canceladas (total)" valor={resumo.canceladas} tom={resumo.canceladas ? "critico" : undefined} titulo="Todas as carregadas, de qualquer data" />
            </div>
            {consultas.length >= LIMITE_BOOTSTRAP ? (
              <div className="ba-aviso" data-tom="atencao">
                <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
                <p>O servidor carrega no máximo {LIMITE_BOOTSTRAP} consultas — as mais recentes. Consultas muito antigas podem não aparecer aqui.</p>
              </div>
            ) : null}
            <p className="text-sm ba-texto-2" aria-live="polite">
              {lista.length} {lista.length === 1 ? "consulta" : "consultas"}
              {lista.length > visiveis.length ? ` · mostrando ${visiveis.length}` : ""}
            </p>
            {lista.length === 0 ? (
              <div className="ba-card" data-denso="true">
                <EstadoVazio icone={CalendarDays} titulo="Nenhuma consulta com esses filtros" texto="Mude o período ou limpe a busca." />
              </div>
            ) : largo ? (
              <TabelaAgenda linhas={visiveis} agora={agora} selecionada={idAberto} onAbrir={(c) => abrir(c)} />
            ) : (
              <LinhaDoTempo lista={visiveis} agora={agora} onAbrir={abrir} />
            )}
            {lista.length > visiveis.length ? (
              <button type="button" onClick={() => setLimite((l) => l + PAGINA)} className="ba-botao ba-botao-secundario w-full">
                Mostrar mais {Math.min(PAGINA, lista.length - visiveis.length)}
              </button>
            ) : null}
          </>
        )}
      </div>
      <DetalheConsulta
        id={aba === "agenda" ? idAberto : null}
        agora={agora}
        modoInicial={modoInicial}
        onFechar={fecharDetalhe}
        hrefConsulta={(id) => urlAgenda(filtros, { aba, consulta: id })}
      />
    </TelaModulo>
  );
}

function Kpi({ rotulo, valor, tom, titulo }: { rotulo: string; valor: number; tom?: string; titulo?: string }) {
  return (
    <div role="listitem" title={titulo} className="ba-card min-w-0" data-tom={tom} data-denso="true">
      <p className="ba-rotulo">{rotulo}</p>
      <p className="ba-numero text-2xl lg:text-3xl tabular-nums">{valor}</p>
    </div>
  );
}

function BarraFiltros({ filtros, onMudar, medicos }: { filtros: Filtros; onMudar: (f: Partial<Filtros>) => void; medicos: { id: string; nome: string }[] }) {
  const largo = useLargo();
  const [folha, setFolha] = useState(false);
  const ativos =
    Number(filtros.status !== "todos") +
    Number(filtros.pago !== "todos") +
    Number(filtros.tipo !== "todos") +
    Number(Boolean(filtros.medicoId));
  const seletores = (
    <>
      <Seletor rotulo="Status" valor={filtros.status} onMudar={(v) => onMudar({ status: v as Filtros["status"] })}>
        <option value="todos">Todos os status</option>
        {STATUS_FILTRO.map((s) => (
          <option key={s} value={s}>
            {estadoConsulta(s).rotulo}
          </option>
        ))}
      </Seletor>
      <Seletor rotulo="Pagamento" valor={filtros.pago} onMudar={(v) => onMudar({ pago: v as Filtros["pago"] })}>
        <option value="todos">Pagas e não pagas</option>
        <option value="pago">Só pagas</option>
        <option value="nao_pago">Só não pagas</option>
      </Seletor>
      <Seletor rotulo="Tipo" valor={filtros.tipo} onMudar={(v) => onMudar({ tipo: v as Filtros["tipo"] })}>
        <option value="todos">Todos os tipos</option>
        {TIPO_FILTRO.map((t) => (
          <option key={t} value={t}>
            {ROTULO_TIPO_ATENDIMENTO[t]}
          </option>
        ))}
      </Seletor>
      <Seletor rotulo="Médico" valor={filtros.medicoId} onMudar={(v) => onMudar({ medicoId: v })} className="lg:min-w-64">
        <option value="">Todos os médicos</option>
        {medicos.map((m) => (
          <option key={m.id} value={m.id}>
            {m.nome}
          </option>
        ))}
      </Seletor>
    </>
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-col lg:flex-row gap-2">
        <div className="flex flex-col gap-2 min-w-0 flex-1 sm:flex-row sm:items-center">
          <CampoBusca
            valor={filtros.busca}
            onChange={(v) => onMudar({ busca: v })}
            dica="Buscar paciente, médico ou especialidade"
            rotulo="Buscar por paciente, médico ou especialidade"
          />
          {!largo ? (
            <button
              type="button"
              onClick={() => setFolha(true)}
              className="ba-botao ba-botao-secundario !min-h-11 shrink-0"
              aria-expanded={folha}
              aria-controls="filtros-agenda"
            >
              <ListFilter className="w-4 h-4" aria-hidden />
              Filtros
              {ativos ? <span className="tabular-nums">· {ativos}</span> : null}
            </button>
          ) : null}
        </div>
        <div role="group" aria-label="Período" className="ba-abas self-start max-w-full">
          {PERIODOS.map((p) => (
            <button key={p.id} type="button" aria-pressed={filtros.periodo === p.id} onClick={() => onMudar({ periodo: p.id })} className="ba-aba !min-h-11 shrink-0">
              {p.rotulo}
            </button>
          ))}
        </div>
      </div>
      {largo ? <div className="flex flex-wrap gap-2">{seletores}</div> : (
        <SheetAdmin aberto={folha} onFechar={() => setFolha(false)} titulo="Filtros da agenda" descricao="Status, pagamento, tipo e médico.">
          <div id="filtros-agenda" className="space-y-3 px-5 pb-5">
            {seletores}
          </div>
        </SheetAdmin>
      )}
    </div>
  );
}

function Seletor({ rotulo, valor, onMudar, children, className = "" }: { rotulo: string; valor: string; onMudar: (v: string) => void; children: ReactNode; className?: string }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="sr-only">{rotulo}</span>
      <select value={valor} onChange={(e) => onMudar(e.target.value)} className="ba-entrada w-full" aria-label={rotulo}>
        {children}
      </select>
    </label>
  );
}

/** Celular/tablet: linha do tempo por dia, cabeçalho do dia fixo no topo. */
function LinhaDoTempo({ lista, agora, onAbrir }: { lista: Consulta[]; agora: number; onAbrir: (c: Consulta, modo?: "detalhe" | "editar" | "cancelar") => void }) {
  return (
    <div className="space-y-4">
      {agruparPorDia(lista).map((g) => (
        <section key={g.dia} aria-label={rotuloDia(g.ts, agora)}>
          <h2 className="ba-dia-fixo">
            <span>{rotuloDia(g.ts, agora)}</span>
            <span className="tabular-nums">
              {g.itens.length} {g.itens.length === 1 ? "consulta" : "consultas"}
            </span>
          </h2>
          <div className="grid gap-2 md:grid-cols-2">
            {g.itens.map((c) => {
              const chips = chipsConsulta(c, agora);
              return (
                <CardDeslizavel
                  key={c.id}
                  rotulo={`Consulta de ${c.paciente} às ${horaDe(c.ts)}`}
                  tom={chips[0].tom}
                  denso
                  onAbrir={() => onAbrir(c)}
                  direita={{ id: "editar", rotulo: "Editar ou remarcar", icone: Pencil, tom: "sinal", modo: "confirmar", executar: () => onAbrir(c, "editar") }}
                  esquerda={
                    podeCancelar(c)
                      ? { id: "cancelar", rotulo: "Cancelar…", icone: CalendarX2, tom: "critico", modo: "confirmar", executar: () => onAbrir(c, "cancelar") }
                      : undefined
                  }
                >
                  <div className="flex gap-3">
                    <div className="shrink-0 w-14">
                      <p className="ba-numero text-xl tabular-nums leading-none">{horaDe(c.ts)}</p>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold leading-snug break-words">{c.paciente}</p>
                      <p className="text-xs ba-texto-2 break-words">
                        {c.medico} · {c.especialidade}
                      </p>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {chips.map((e) => (
                          <ChipEstado key={e.rotulo} estado={e} />
                        ))}
                      </div>
                      {c.motivoCancelamento ? (
                        <p className="text-xs mt-1 break-words" style={{ color: "var(--ba-critico)" }}>
                          Motivo: {c.motivoCancelamento}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </CardDeslizavel>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Desktop: tabela densa; o detalhe abre no painel à direita. */
function TabelaAgenda({ linhas, agora, selecionada, onAbrir }: { linhas: Consulta[]; agora: number; selecionada: string | null; onAbrir: (c: Consulta) => void }) {
  const colunas: ColunaAdmin<Consulta>[] = [
    {
      id: "quando",
      titulo: "Quando",
      largura: "9.5rem",
      render: (c) => (
        <span className="whitespace-nowrap">
          <span className="ba-texto-2">{rotuloDia(c.ts, agora)}</span> <b className="tabular-nums">{horaDe(c.ts)}</b>
        </span>
      ),
    },
    { id: "paciente", titulo: "Paciente", render: (c) => <span className="font-bold break-words">{c.paciente}</span> },
    { id: "medico", titulo: "Médico", render: (c) => <span className="break-words">{c.medico}</span> },
    { id: "esp", titulo: "Especialidade", secundaria: true, render: (c) => <span className="ba-texto-2">{c.especialidade}</span> },
    {
      id: "status",
      titulo: "Status",
      render: (c) => (
        <span className="flex flex-wrap gap-1 py-1">
          {chipsConsulta(c, agora)
            .filter((e) => e.rotulo !== "Pago" && e.rotulo !== "Não pago")
            .map((e) => (
              <ChipEstado key={e.rotulo} estado={e} />
            ))}
          {c.status === "cancelada" ? null : <ChipEstado estado={c.pago ? { rotulo: "Pago", tom: "ok" } : { rotulo: "Não pago", tom: "atencao" }} />}
        </span>
      ),
    },
    { id: "valor", titulo: "Valor", tipo: "num", largura: "7.5rem", render: (c) => (c.valor ? brl(centavosDoValor(c.valor)) : "—") },
  ];
  return <TabelaAdmin rotulo="Consultas" colunas={colunas} linhas={linhas} chave={(c) => c.id} onAbrir={onAbrir} selecionada={selecionada} alturaMax="none" />;
}
