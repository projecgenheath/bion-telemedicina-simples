"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Info,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { useBion, type Medico } from "@/lib/bion-store";
import { diaFusoClinica } from "@/lib/bion-tipos";
import {
  AVISO_HORARIO_VEDADO,
  gerarGrade,
  INTERVALO_MINIMO,
  DURACAO_MINIMA,
  sugerirParametros,
  validarGrade,
  type ParametrosGrade,
} from "../metricas";
import {
  gradeDeCampos,
  horariosDoDia,
  gradesIguais,
  serializarGrade,
  type GradeSemana,
} from "@/lib/grade-semana";
import { Campo, SheetMedico } from "./SheetMedico";
import { AgendaDoDia } from "./AgendaDoDia";
import { avisarDadosMedicoAlterados } from "../useDadosMedico";
import type { Confirmar } from "./useConfirmarSalvamento";
import { chaveGradeLocal, salvarPreferenciaConta } from "@/lib/preferencias-conta";
import { normalizarDiasAtendimento } from "@/lib/dias-atendimento";

/** Mesmas regras do servidor para o bloqueio em intervalo (bloqueio-agenda.ts). */
const HORIZONTE_PERIODO_DIAS = 365;
const MAX_DIAS_PERIODO = 62;
const MOTIVO_PERIODO_MAX = 120;

/** Nº de dias de `de` a `ate`, inclusive (datas civis, sem fuso). */
function diasDoPeriodo(de: string, ate: string): number {
  const a = Date.parse(`${de}T00:00:00Z`);
  const b = Date.parse(`${ate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

/** "2026-10-05" → "05/10/2026". */
const rotuloData = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

type DiaAfetado = { dia: string; consultas: number; reservas: number };
type FasePeriodo =
  | { tipo: "form" }
  | { tipo: "confirmar"; consultas: number; reservas: number; diasAfetados: DiaAfetado[] }
  | { tipo: "salvando" }
  | {
      tipo: "resultado";
      bloqueados: number;
      jaBloqueados: number;
      canceladas: number;
      reservasLiberadas: number;
      falhas: { dia: string; erro: string }[];
    };

type RespostaPeriodo = {
  erro?: string;
  consultas?: number;
  reservas?: number;
  diasAfetados?: DiaAfetado[];
  bloqueados?: string[];
  jaBloqueados?: string[];
  canceladas?: number;
  reservasLiberadas?: number;
  falhas?: { dia: string; erro: string }[];
};

/**
 * Bloquear VÁRIOS dias de uma vez (férias): POST /api/medico/agenda/bloqueios
 * com { diaInicio, diaFim } — o servidor bloqueia dia a dia (mesma trava e
 * mesmas regras do bloqueio de um dia) e devolve UM resumo. Se algum dia do
 * período tiver consultas/reservas, a primeira chamada volta 409 com o
 * detalhamento e NADA é gravado: a confirmação (com cancelarConsultas) é do
 * período inteiro. A resposta do POST é a confirmação real do salvamento.
 */
function BloqueioPeriodo({ onExecutando }: { onExecutando: (rodando: boolean) => void }) {
  const hojeIso = diaFusoClinica(0).iso;
  const limiteIso = diaFusoClinica(HORIZONTE_PERIODO_DIAS).iso;
  const [de, setDe] = useState(hojeIso);
  const [ate, setAte] = useState(hojeIso);
  const [motivo, setMotivo] = useState("");
  const [fase, setFase] = useState<FasePeriodo>({ tipo: "form" });
  const [erroEnvio, setErroEnvio] = useState<string | null>(null);
  const totalDias = diasDoPeriodo(de, ate);
  const erroForm =
    de < hojeIso || ate < hojeIso
      ? "O período não pode incluir um dia que já passou."
      : ate < de
        ? "O fim do período precisa ser no mesmo dia do início ou depois dele."
        : de > limiteIso || ate > limiteIso
          ? `Bloqueie no máximo ${HORIZONTE_PERIODO_DIAS} dias à frente.`
          : totalDias > MAX_DIAS_PERIODO
            ? `No máximo ${MAX_DIAS_PERIODO} dias por vez (este período tem ${totalDias}). Divida em dois períodos, se precisar.`
            : null;

  const enviar = async (cancelarConsultas: boolean) => {
    setErroEnvio(null);
    setFase({ tipo: "salvando" });
    onExecutando(true);
    let status = 0;
    let json: RespostaPeriodo | null = null;
    try {
      const res = await fetch("/api/medico/agenda/bloqueios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diaInicio: de,
          diaFim: ate,
          motivo: motivo.trim().slice(0, MOTIVO_PERIODO_MAX),
          cancelarConsultas,
        }),
      });
      status = res.status;
      json = (await res.json().catch(() => null)) as RespostaPeriodo | null;
    } catch {
      json = null;
    }
    onExecutando(false);
    if (status === 409 && json && typeof json.consultas === "number" && !cancelarConsultas) {
      // O servidor contou consultas/reservas no período e não gravou nada:
      // pede a confirmação do período inteiro com o detalhamento.
      setFase({ tipo: "confirmar", consultas: json.consultas, reservas: json.reservas ?? 0, diasAfetados: json.diasAfetados ?? [] });
      return;
    }
    if (status < 200 || status >= 300 || !json) {
      setErroEnvio(json?.erro ?? "Falha de conexão com o servidor. Tente de novo.");
      setFase({ tipo: "form" });
      return;
    }
    avisarDadosMedicoAlterados();
    setFase({
      tipo: "resultado",
      bloqueados: json.bloqueados?.length ?? 0,
      jaBloqueados: json.jaBloqueados?.length ?? 0,
      canceladas: json.canceladas ?? 0,
      reservasLiberadas: json.reservasLiberadas ?? 0,
      falhas: json.falhas ?? [],
    });
  };

  return (
    <section aria-labelledby="bm-bloqueio-periodo-titulo" className="space-y-3">
      <div>
        <h3 id="bm-bloqueio-periodo-titulo" className="bm-cfg-titulo">
          <Ban className="h-[18px] w-[18px]" aria-hidden /> Férias ou vários dias
        </h3>
        <p className="bm-cfg-texto-2 mt-0.5">
          Bloqueia o período inteiro de uma vez, dia a dia, com as mesmas regras do bloqueio de um dia. Para desbloquear, use a
          agenda do dia de cada data.
        </p>
      </div>

      {fase.tipo === "form" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="bm-cfg-rotulo">De</span>
              <input
                type="date"
                min={hojeIso}
                max={limiteIso}
                value={de}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) setDe(v);
                }}
                className="bp-entrada bm-cfg-campo mt-1 w-full"
              />
            </label>
            <label className="block">
              <span className="bm-cfg-rotulo">Até</span>
              <input
                type="date"
                min={hojeIso}
                max={limiteIso}
                value={ate}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) setAte(v);
                }}
                className="bp-entrada bm-cfg-campo mt-1 w-full"
              />
            </label>
          </div>
          <label className="block">
            <span className="bm-cfg-rotulo">Motivo (opcional, só você vê)</span>
            <input
              type="text"
              value={motivo}
              maxLength={MOTIVO_PERIODO_MAX}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex.: férias, congresso"
              className="bp-entrada bm-cfg-campo mt-1 w-full"
            />
          </label>
          {erroForm ? (
            <p className="bm-cfg-erro" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              <span>{erroForm}</span>
            </p>
          ) : (
            <p className="bm-cfg-texto-2 text-xs">
              {totalDias === 1 ? "1 dia" : `${totalDias} dias`}: de {rotuloData(de)} a {rotuloData(ate)}.
            </p>
          )}
          {erroEnvio ? (
            <p className="bm-cfg-erro" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              <span>{erroEnvio}</span>
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => void enviar(false)}
            disabled={Boolean(erroForm)}
            className="bm-cfg-botao-sec w-full justify-center disabled:cursor-not-allowed"
          >
            <Ban className="w-4 h-4" aria-hidden /> Bloquear período
          </button>
        </div>
      ) : null}

      {fase.tipo === "confirmar" ? (
        <div
          role="alertdialog"
          aria-labelledby="bm-bloqueio-periodo-confirmar-titulo"
          aria-describedby="bm-bloqueio-periodo-confirmar-texto"
          className="rounded-2xl border-2 border-red-700 dark:border-red-300 p-4 space-y-3"
        >
          <h4 id="bm-bloqueio-periodo-confirmar-titulo" className="text-base font-black inline-flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-700 dark:text-red-300" aria-hidden />
            Cancelar e bloquear o período?
          </h4>
          <div id="bm-bloqueio-periodo-confirmar-texto" className="text-sm space-y-2">
            <p>
              De {rotuloData(de)} a {rotuloData(ate)} ({totalDias === 1 ? "1 dia" : `${totalDias} dias`}). Os pacientes não vão
              conseguir agendar nem remarcar para esses dias. Você pode desbloquear depois, dia a dia.
            </p>
            {fase.consultas > 0 ? (
              <p>
                {fase.consultas === 1 ? "1 consulta será cancelada" : `${fase.consultas} consultas serão canceladas`}: os
                pacientes <strong>não pagam multa</strong>. Quem já pagou escolhe entre <strong>reembolso integral</strong> ou{" "}
                <strong>remarcar</strong> sem custo; consultas ainda não pagas são canceladas. Desbloquear não desfaz isso.
              </p>
            ) : null}
            {fase.reservas > 0 ? (
              <p>
                {fase.reservas === 1
                  ? "1 reserva de remarcação aguardando pagamento nesses dias será liberada (o paciente é avisado)."
                  : `${fase.reservas} reservas de remarcação aguardando pagamento nesses dias serão liberadas (os pacientes são avisados).`}
              </p>
            ) : null}
          </div>
          {fase.diasAfetados.length ? (
            <ul className="text-sm space-y-0.5">
              {fase.diasAfetados.map((d) => (
                <li key={d.dia} className="flex justify-between gap-2">
                  <span>{rotuloData(d.dia)}</span>
                  <span className="font-bold">
                    {d.consultas ? `${d.consultas} ${d.consultas === 1 ? "consulta" : "consultas"}` : ""}
                    {d.consultas && d.reservas ? " · " : ""}
                    {d.reservas ? `${d.reservas} ${d.reservas === 1 ? "reserva" : "reservas"}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setFase({ tipo: "form" })}
              className="py-2.5 rounded-xl text-sm font-bold border border-bion-ink/25 dark:border-white/25"
            >
              Voltar
            </button>
            <button
              type="button"
              onClick={() => void enviar(true)}
              className="py-2.5 rounded-xl text-sm font-bold bg-red-700 text-white hover:bg-red-800 dark:bg-red-300 dark:text-zinc-950 dark:hover:bg-red-200"
            >
              Cancelar e bloquear o período
            </button>
          </div>
        </div>
      ) : null}

      {fase.tipo === "salvando" ? (
        <div className="rounded-2xl border border-bion-ink/15 dark:border-white/15 p-4" role="status" aria-live="polite">
          <div className="text-sm font-bold inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden />
            Bloqueando {totalDias === 1 ? "o dia" : `os ${totalDias} dias`}…
          </div>
          <p className="text-xs mt-1 text-bion-ink/70 dark:text-bion-paper/70">Não feche esta tela até terminar.</p>
        </div>
      ) : null}

      {fase.tipo === "resultado" ? (
        <div className="rounded-2xl border border-bion-ink/15 dark:border-white/15 p-4 space-y-2" role="status" aria-live="polite">
          <h4 className="text-sm font-black inline-flex items-center gap-2">
            {fase.falhas.length ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300" aria-hidden />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-300" aria-hidden />
            )}
            {fase.falhas.length && fase.bloqueados === 0
              ? "Nenhum dia foi bloqueado"
              : `Período bloqueado · ${fase.bloqueados} ${fase.bloqueados === 1 ? "dia" : "dias"}${
                  fase.jaBloqueados ? ` (${fase.jaBloqueados} já ${fase.jaBloqueados === 1 ? "estava bloqueado" : "estavam bloqueados"})` : ""
                }${fase.canceladas ? ` · ${fase.canceladas} ${fase.canceladas === 1 ? "consulta cancelada" : "consultas canceladas"}` : ""}${
                  fase.reservasLiberadas ? ` · ${fase.reservasLiberadas} ${fase.reservasLiberadas === 1 ? "reserva liberada" : "reservas liberadas"}` : ""
                }`}
          </h4>
          {fase.canceladas || fase.reservasLiberadas ? (
            <p className="text-sm text-bion-ink/75 dark:text-bion-paper/75">Os pacientes foram avisados pelo app.</p>
          ) : null}
          {fase.falhas.length ? (
            <ul className="text-sm space-y-1" aria-label="Dias que não foram bloqueados">
              {fase.falhas.map((f) => (
                <li key={f.dia} className="text-red-700 dark:text-red-300">
                  <span className="font-bold">{rotuloData(f.dia)}</span>: {f.erro}
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            onClick={() => setFase({ tipo: "form" })}
            className="text-sm font-bold text-bion-sea dark:text-[#9dbcf7] underline underline-offset-2"
          >
            Bloquear outro período
          </button>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Parâmetros do formulário da grade (início, fim, duração, intervalo e pausa
 * diária). Antes ficavam SÓ neste aparelho (apontado no PR #285); agora vão
 * para a conta (PreferenciaUsuario.agendaGrade, migration 20261208d) e o
 * localStorage fica como cópia — a sincronização ao abrir o app traz o valor
 * da conta para cá antes de a folha abrir.
 */
const chaveLocal = chaveGradeLocal;

function lerParametros(medico: Medico): ParametrosGrade {
  try {
    const salvo = localStorage.getItem(chaveLocal(medico.id));
    if (salvo) {
      const p = JSON.parse(salvo) as ParametrosGrade;
      if (!validarGrade(p)) return p;
    }
  } catch {
    /* ignora */
  }
  return sugerirParametros(medico.horariosDisponiveis);
}

const ROTULOS_DIA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const NOMES_DIA_LONGO = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Alvo da edição da grade: o padrão (todos os dias) ou um dia da semana. */
type AlvoGrade = "padrao" | number;

/**
 * Agenda — gera a lista de horários de início (duração + intervalo ≥ 10 min
 * + pausa diária) e grava em PerfilMedico.horariosDisponiveis (único
 * caminho de gravação existente). Os parâmetros da grade ficam só neste
 * aparelho; dias de atendimento e pausas semanais agora vão ao servidor
 * (PATCH /api/medicos/[id] aceita desde a correção P1).
 * Grade por dia da semana: além do padrão, cada dia pode ter a sua lista
 * própria (sábado curto, noite estendida…) — regra única em
 * lib/grade-semana.ts; o PATCH recebe horariosDisponiveis (padrão) e
 * horariosPorDia (listas próprias) como campos independentes.
 */
export function AgendaSheet({
  aberto,
  onFechar,
  medico,
  confirmar,
}: {
  aberto: boolean;
  onFechar: () => void;
  medico: Medico;
  /** Compara a grade pela serialização canônica (lib/grade-semana). */
  confirmar: Confirmar<string>;
}) {
  const { atualizarMedico } = useBion();
  const [p, setP] = useState<ParametrosGrade>(() => lerParametros(medico));
  const [excluidos, setExcluidos] = useState<Set<string>>(() => new Set());
  // Grade por dia: `listas` guarda as listas JÁ COMITADAS de cada alvo; o
  // formulário (p + excluidos) edita o alvo corrente e é comitado ao trocar
  // de alvo ou ao salvar. `diferente` = o dia corrente tem lista própria.
  const gradeAtual: GradeSemana = gradeDeCampos(medico.horariosDisponiveis, medico.horariosPorDia);
  const [alvo, setAlvo] = useState<AlvoGrade>("padrao");
  const [listas, setListas] = useState<GradeSemana>(() => gradeDeCampos(medico.horariosDisponiveis, medico.horariosPorDia));
  const [diferente, setDiferente] = useState(false);
  const [copiarDe, setCopiarDe] = useState<string>("");
  // M-11: o estado inicial vem do que o médico JÁ SALVOU no servidor (o delta
  // do store traz diasAtendimento/pausasSemanais desde a correção P1) — antes
  // era sempre o padrão seg–sex sem pausas, ignorando o que foi gravado.
  // Vazio é fiel ao servidor: diasAtendimento vazio significa "todos os
  // dias". Converter vazio em seg–sex aqui faria qualquer outro salvamento
  // gravar seg–sex sem o usuário ter escolhido os dias.
  const [diasSemana, setDiasSemana] = useState<Set<number>>(
    () => new Set(medico.diasAtendimento ?? []),
  );
  const [pausas, setPausas] = useState<{dia: number; inicio: string; fim: string}[]>(() => [...(medico.pausasSemanais ?? [])]);
  /** "Cancelar agenda do dia" em andamento: a folha não fecha no meio. */
  const [cancelandoDia, setCancelandoDia] = useState(false);
  const [salvando, setSalvando] = useState(false);
  /** Aba visível: configuração da semana ou ações em dias específicos. */
  const [aba, setAba] = useState<"horarios" | "dias">("horarios");
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);
  const fechar = () => {
    if (!cancelandoDia && !salvando) onFechar();
  };
  const erro = validarGrade(p);
  const gerados = useMemo(() => gerarGrade(p), [p]);
  const finais = gerados.filter((h) => !excluidos.has(h));
  const atual = [...gradeAtual.padrao].sort();

  /** Grade com o formulário corrente comitado sobre `base`. */
  const comitar = (base: GradeSemana): GradeSemana => {
    if (alvo === "padrao") return { padrao: [...finais], dias: { ...base.dias } };
    const dias = { ...base.dias };
    if (diferente) dias[String(alvo)] = [...finais];
    else delete dias[String(alvo)];
    return { padrao: [...base.padrao], dias };
  };
  const gradeEditada = comitar(listas);
  /** Lista efetiva de um alvo dentro de uma grade (própria ou padrão). */
  const listaDe = (g: GradeSemana, a: AlvoGrade): string[] =>
    a === "padrao" ? [...g.padrao] : horariosDoDia(g, a);

  const trocarAlvo = (novo: AlvoGrade) => {
    if (novo === alvo) return;
    const commit = comitar(listas);
    setListas(commit);
    setP(sugerirParametros(listaDe(commit, novo)));
    setExcluidos(new Set());
    setDiferente(novo !== "padrao" && commit.dias[String(novo)] !== undefined);
    setCopiarDe("");
    setAlvo(novo);
  };

  /** Copia a lista efetiva de outro alvo para o formulário corrente. */
  const aplicarCopia = () => {
    if (copiarDe === "") return;
    const fonte: AlvoGrade = copiarDe === "padrao" ? "padrao" : Number(copiarDe);
    setP(sugerirParametros(listaDe(gradeEditada, fonte)));
    setExcluidos(new Set());
    if (alvo !== "padrao") setDiferente(true);
  };

  // M-11: salva quando QUALQUER parte mudou (grade, dias ou pausas) — antes,
  // mudar só dias/pausas deixava o botão travado em "igual à atual".
  const diasAtual = [...(medico.diasAtendimento ?? [])].sort((a, b) => a - b).join(",");
  const diasNovo = Array.from(diasSemana).sort((a, b) => a - b).join(",");
  const pausasAtual = JSON.stringify([...(medico.pausasSemanais ?? [])].sort((a, b) => a.dia - b.dia || a.inicio.localeCompare(b.inicio)));
  const pausasNovo = JSON.stringify([...pausas].sort((a, b) => a.dia - b.dia || a.inicio.localeCompare(b.inicio)));
  const nadaMudou = gradesIguais(gradeEditada, gradeAtual) && diasAtual === diasNovo && pausasAtual === pausasNovo;
  // M-11: valida pausas — início antes do fim, sem sobreposição no mesmo dia.
  const erroPausas = useMemo(() => {
    for (const pa of pausas) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(pa.inicio) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(pa.fim)) {
        return "Pausa com horário inválido (use HH:MM).";
      }
      if (pa.inicio >= pa.fim) return "A pausa precisa começar antes de terminar.";
      for (const outra of pausas) {
        if (outra !== pa && outra.dia === pa.dia && pa.inicio < outra.fim && outra.inicio < pa.fim) {
          return "Duas pausas se sobrepõem no mesmo dia.";
        }
      }
    }
    return null;
  }, [pausas]);

  const set = <K extends keyof ParametrosGrade>(k: K, v: ParametrosGrade[K]) => setP((x) => ({ ...x, [k]: v }));
  const num = (s: string) => (s === "" ? Number.NaN : Number.parseInt(s, 10));

  const alternar = (h: string) =>
    setExcluidos((s) => {
      const n = new Set(s);
      if (n.has(h)) n.delete(h);
      else n.add(h);
      return n;
    });

  const salvar = async () => {
    if (erro || erroPausas || gradeEditada.padrao.length === 0 || salvando) return;
    setErroSalvar(null);
    setSalvando(true);
    atualizarMedico(medico.id, {
      horariosDisponiveis: gradeEditada.padrao,
      horariosPorDia: gradeEditada.dias,
      diasAtendimento: normalizarDiasAtendimento(Array.from(diasSemana)),
      pausasSemanais: pausas,
    });
    // Só fecha com a confirmação real (delta do servidor). Sem confirmação
    // em tempo, a folha fica aberta com erro + retry, em vez de fechar
    // fingindo sucesso.
    const qtdDiasProprios = Object.keys(gradeEditada.dias).length;
    const ok = await confirmar(
      serializarGrade(gradeEditada),
      "Salvando horários…",
      qtdDiasProprios
        ? `Agenda atualizada: ${gradeEditada.padrao.length} horários no padrão e ${qtdDiasProprios} dia(s) com grade própria`
        : `Agenda atualizada: ${gradeEditada.padrao.length} horários por dia`,
    );
    setSalvando(false);
    if (!ok) {
      setErroSalvar("Não foi possível confirmar o salvamento. Verifique sua conexão e toque em Salvar novamente.");
      return;
    }
    // Cópia no aparelho + conta. Sem rede, fica pendente e sobe na próxima
    // abertura (a grade em si já foi salva no servidor acima).
    void salvarPreferenciaConta("agendaGrade", p);
    onFechar();
  };

  /** Ordem de leitura da semana no Brasil: segunda primeiro, domingo por último. */
  const ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0];
  /** Resumo da semana com as alterações AINDA NÃO SALVAS (com o formulário
   *  inválido, usa a última versão válida das listas). Só exibição. */
  const gradeResumo = erro ? listas : gradeEditada;
  const resumoSemana = ORDEM_SEMANA.map((i) => {
    const lista = [...horariosDoDia(gradeResumo, i)].sort();
    return {
      dia: i,
      atende: diasSemana.size === 0 || diasSemana.has(i),
      lista,
      propria: gradeResumo.dias[String(i)] !== undefined,
      pausasDia: pausas.filter((pa) => pa.dia === i).sort((a, b) => a.inicio.localeCompare(b.inicio)),
    };
  });
  const alvoAtendido = alvo === "padrao" || diasSemana.size === 0 || diasSemana.has(alvo);
  const nomeAlvo = alvo === "padrao" ? "Padrão" : NOMES_DIA_LONGO[alvo];
  const bloqueado = cancelandoDia || salvando;
  const semNadaSalvo = atual.length === 0 && Object.keys(gradeAtual.dias).length === 0;
  const editarDia = (i: number) => {
    trocarAlvo(i);
    requestAnimationFrame(() =>
      document.getElementById("bm-cfg-grade")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };
  const atualizarPausa = (idx: number, campo: Partial<{ dia: number; inicio: string; fim: string }>) =>
    setPausas((list) => list.map((x, i) => (i === idx ? { ...x, ...campo } : x)));

  return (
    <SheetMedico
      aberto={aberto}
      onFechar={fechar}
      podeFecharArrastando={() => !cancelandoDia && !salvando}
      titulo="Minha agenda"
      subtitulo="Defina quando você atende e bloqueie dias quando precisar."
      largura="md:max-w-[720px]"
      className="bm-cfg"
    >
      <div className="bm-cfg-abas" role="tablist" aria-label="Partes da agenda">
        <button
          type="button"
          role="tab"
          id="bm-cfg-aba-horarios"
          aria-selected={aba === "horarios"}
          aria-controls="bm-cfg-painel-horarios"
          disabled={bloqueado && aba !== "horarios"}
          onClick={() => setAba("horarios")}
          className="bm-cfg-aba"
        >
          <Clock className="h-4 w-4" aria-hidden /> Horários
        </button>
        <button
          type="button"
          role="tab"
          id="bm-cfg-aba-dias"
          aria-selected={aba === "dias"}
          aria-controls="bm-cfg-painel-dias"
          disabled={bloqueado && aba !== "dias"}
          onClick={() => setAba("dias")}
          className="bm-cfg-aba"
        >
          <CalendarOff className="h-4 w-4" aria-hidden /> Dias e bloqueios
        </button>
      </div>

      {/* Os dois painéis ficam montados (só um visível): trocar de aba não
          perde o que foi digitado nem reinicia uma ação em andamento. */}
      <div
        role="tabpanel"
        id="bm-cfg-painel-horarios"
        aria-labelledby="bm-cfg-aba-horarios"
        hidden={aba !== "horarios"}
        className="space-y-4"
      >
        {/* ---------- Resumo da semana ---------- */}
        <section className="bm-cfg-cartao" aria-labelledby="bm-cfg-resumo-titulo">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 id="bm-cfg-resumo-titulo" className="bm-cfg-titulo">
                <CalendarDays className="h-[18px] w-[18px]" aria-hidden /> Sua semana
              </h3>
              <p className="bm-cfg-texto-2 mt-0.5">
                {nadaMudou
                  ? "Como os pacientes veem a sua agenda hoje."
                  : semNadaSalvo
                    ? "Sugestão para começar — revise abaixo e salve."
                    : "Prévia com as suas alterações — ainda não salvas."}
              </p>
            </div>
            {!nadaMudou ? <span className="bm-cfg-selo bm-cfg-selo-aviso">Não salvo</span> : null}
          </div>
          {semNadaSalvo ? (
            <p className="bm-cfg-aviso mt-3">
              <Info className="h-4 w-4 shrink-0" aria-hidden />
              <span>Nenhum horário cadastrado — os pacientes veem a grade padrão da plataforma. Ajuste abaixo e salve.</span>
            </p>
          ) : null}
          <ul className="bm-cfg-semana mt-3" aria-label="Resumo da semana">
            {resumoSemana.map((r) => {
              const faixa = r.lista.length ? `${r.lista[0]} a ${r.lista[r.lista.length - 1]}` : "";
              return (
                <li key={r.dia}>
                  <button
                    type="button"
                    onClick={() => editarDia(r.dia)}
                    className={`bm-cfg-semana-linha ${r.atende ? "" : "bm-cfg-semana-folga"}`}
                    aria-label={`${NOMES_DIA_LONGO[r.dia]}: ${
                      !r.atende
                        ? "não atende"
                        : r.lista.length
                          ? `${r.lista.length} horários, de ${faixa}${r.propria ? ", grade própria" : ""}`
                          : "sem horários"
                    }${r.pausasDia.length ? `, pausa ${r.pausasDia.map((pa) => `${pa.inicio} às ${pa.fim}`).join(" e ")}` : ""}. Editar horários`}
                  >
                    <span className="bm-cfg-semana-dia">{ROTULOS_DIA[r.dia]}</span>
                    <span className="min-w-0 flex-1">
                      {!r.atende ? (
                        <span className="bm-cfg-texto-2">Não atende</span>
                      ) : r.lista.length ? (
                        <>
                          <span className="font-medium tabular-nums">{faixa}</span>
                          <span className="bm-cfg-texto-2"> · {r.lista.length} {r.lista.length === 1 ? "horário" : "horários"}</span>
                        </>
                      ) : (
                        <span className="bm-cfg-texto-2">Sem horários</span>
                      )}
                      {r.atende && r.pausasDia.length ? (
                        <span className="block text-xs bm-cfg-texto-2 tabular-nums">
                          Pausa {r.pausasDia.map((pa) => `${pa.inicio}–${pa.fim}`).join(", ")}
                        </span>
                      ) : null}
                    </span>
                    {r.atende && r.propria ? <span className="bm-cfg-selo">Própria</span> : null}
                    <ChevronRight className="h-4 w-4 shrink-0 bm-cfg-texto-2" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* ---------- 1. Dias de atendimento ---------- */}
        <section className="bm-cfg-cartao" aria-labelledby="bm-cfg-dias-titulo">
          <h3 id="bm-cfg-dias-titulo" className="bm-cfg-titulo">
            <span className="bm-cfg-passo" aria-hidden>1</span> Dias de atendimento
          </h3>
          <p className="bm-cfg-texto-2 mt-0.5">Toque para ligar ou desligar um dia.</p>
          <div className="bm-cfg-chips mt-3" role="group" aria-label="Dias de atendimento">
            {ORDEM_SEMANA.map((i) => {
              // Vazio no servidor = TODOS os dias: os chips nascem todos
              // ativos nesse caso (antes apareciam todos apagados, como
              // se nenhum dia fosse atendido). Tocar num chip com a
              // lista vazia desmarca só aquele dia.
              const ativo = diasSemana.size === 0 || diasSemana.has(i);
              return (
                <button
                  key={i}
                  type="button"
                  aria-pressed={ativo}
                  aria-label={NOMES_DIA_LONGO[i]}
                  onClick={() =>
                    setDiasSemana((s) => {
                      if (s.size === 0) return new Set([0, 1, 2, 3, 4, 5, 6].filter((x) => x !== i));
                      const n = new Set(s);
                      if (n.has(i)) n.delete(i);
                      else n.add(i);
                      return n;
                    })
                  }
                  className="bm-cfg-chip bm-cfg-chip-dia"
                >
                  {ativo ? <Check className="h-4 w-4" aria-hidden /> : null}
                  {ROTULOS_DIA[i]}
                </button>
              );
            })}
          </div>
          <p className="bm-cfg-texto-2 text-xs mt-2">
            {diasSemana.size === 0
              ? "Você atende todos os dias. Toque em um dia para deixar de atender nele."
              : "Gravado no servidor ao salvar — o agendamento respeita."}
          </p>
        </section>

        {/* ---------- 2. Horários ---------- */}
        <section id="bm-cfg-grade" className="bm-cfg-cartao scroll-mt-4" aria-labelledby="bm-cfg-grade-titulo">
          <h3 id="bm-cfg-grade-titulo" className="bm-cfg-titulo">
            <span className="bm-cfg-passo" aria-hidden>2</span> Horários das consultas
          </h3>
          <p className="bm-cfg-texto-2 mt-0.5">
            Um padrão vale para todos os dias. Se um dia for diferente (sábado só de manhã, por exemplo), dê a ele uma grade própria.
          </p>

          <div className="mt-3">
            <span className="bm-cfg-rotulo" id="bm-cfg-alvo-rotulo">Editando</span>
            <div className="bm-cfg-chips mt-1.5" role="group" aria-labelledby="bm-cfg-alvo-rotulo">
              <button
                type="button"
                aria-pressed={alvo === "padrao"}
                onClick={() => trocarAlvo("padrao")}
                className="bm-cfg-chip"
              >
                Padrão
              </button>
              {ORDEM_SEMANA.map((i) => {
                const temPropria = listas.dias[String(i)] !== undefined || (alvo === i && diferente);
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={alvo === i}
                    aria-label={`${NOMES_DIA_LONGO[i]}${temPropria ? " (grade própria)" : ""}`}
                    onClick={() => trocarAlvo(i)}
                    className="bm-cfg-chip"
                  >
                    {ROTULOS_DIA[i]}
                    {temPropria ? <span className="bm-cfg-ponto" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
            <p className="bm-cfg-texto-2 text-xs mt-2 inline-flex items-center gap-1.5">
              <span className="bm-cfg-ponto" aria-hidden /> dia com grade própria. Sem grade própria, o dia segue o padrão.
            </p>
          </div>

          {!alvoAtendido ? (
            <p className="bm-cfg-aviso mt-3">
              <Info className="h-4 w-4 shrink-0" aria-hidden />
              <span>
                {NOMES_DIA_LONGO[alvo as number]} está desligado em Dias de atendimento: estes horários só valem se você ligar o dia.
              </span>
            </p>
          ) : null}

          {alvo === "padrao" || diferente ? (
            <div className="mt-4 space-y-4">
              {alvo !== "padrao" ? (
                <div className="bm-cfg-faixa">
                  <p className="text-sm font-medium">{ROTULOS_DIA[alvo as number]} tem grade própria.</p>
                  <button type="button" onClick={() => setDiferente(false)} className="bm-cfg-link">
                    Voltar a usar o padrão
                  </button>
                </div>
              ) : null}
              {alvo !== "padrao" && diferente ? (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="block min-w-0 flex-1">
                    <span className="bm-cfg-rotulo">Copiar a grade de</span>
                    <select
                      id="copiar-grade-de"
                      value={copiarDe}
                      onChange={(e) => setCopiarDe(e.target.value)}
                      className="bp-entrada bm-cfg-campo mt-1 w-full"
                    >
                      <option value="">Escolher…</option>
                      <option value="padrao">Padrão</option>
                      {ORDEM_SEMANA.map((i) => (i === alvo ? null : <option key={i} value={i}>{NOMES_DIA_LONGO[i]}</option>))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={aplicarCopia}
                    disabled={copiarDe === ""}
                    className="bm-cfg-botao-sec"
                  >
                    <Copy className="h-4 w-4" aria-hidden /> Copiar para {ROTULOS_DIA[alvo as number]}
                  </button>
                </div>
              ) : null}

              <div className="bm-cfg-grupos">
                <div className="bm-cfg-grupo" role="group" aria-labelledby="bm-cfg-g-expediente">
                  <span id="bm-cfg-g-expediente" className="bm-cfg-grupo-titulo">Expediente</span>
                  <div className="grid grid-cols-2 gap-3">
                    <Campo rotulo="Começa às">
                      <input type="time" value={p.inicio} onChange={(e) => set("inicio", e.target.value)} className="bp-entrada bm-cfg-campo w-full" />
                    </Campo>
                    <Campo rotulo="Termina às">
                      <input type="time" value={p.fim} onChange={(e) => set("fim", e.target.value)} className="bp-entrada bm-cfg-campo w-full" />
                    </Campo>
                  </div>
                </div>
                <div className="bm-cfg-grupo" role="group" aria-labelledby="bm-cfg-g-consulta">
                  <span id="bm-cfg-g-consulta" className="bm-cfg-grupo-titulo">Cada consulta</span>
                  <div className="grid grid-cols-2 gap-3">
                    <Campo rotulo="Duração">
                      <span className="bm-cfg-sufixo">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={DURACAO_MINIMA}
                          max={240}
                          step={5}
                          value={Number.isNaN(p.duracao) ? "" : p.duracao}
                          onChange={(e) => set("duracao", num(e.target.value))}
                          className="bp-entrada bm-cfg-campo w-full"
                        />
                        <span aria-hidden>min</span>
                      </span>
                    </Campo>
                    <Campo rotulo="Intervalo depois" ajuda={`Mínimo ${INTERVALO_MINIMO} min.`}>
                      <span className="bm-cfg-sufixo">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={INTERVALO_MINIMO}
                          max={240}
                          step={5}
                          value={Number.isNaN(p.intervalo) ? "" : p.intervalo}
                          onChange={(e) => set("intervalo", num(e.target.value))}
                          className="bp-entrada bm-cfg-campo w-full"
                        />
                        <span aria-hidden>min</span>
                      </span>
                    </Campo>
                  </div>
                </div>
                <div className="bm-cfg-grupo" role="group" aria-labelledby="bm-cfg-g-pausa">
                  <span id="bm-cfg-g-pausa" className="bm-cfg-grupo-titulo">
                    Pausa do dia <span className="bm-cfg-texto-2 font-normal">(opcional)</span>
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <Campo rotulo="De">
                      <input type="time" value={p.pausaInicio ?? ""} onChange={(e) => set("pausaInicio", e.target.value || undefined)} aria-label="Pausa do dia — início" className="bp-entrada bm-cfg-campo w-full" />
                    </Campo>
                    <Campo rotulo="Até">
                      <input type="time" value={p.pausaFim ?? ""} onChange={(e) => set("pausaFim", e.target.value || undefined)} aria-label="Pausa do dia — fim" className="bp-entrada bm-cfg-campo w-full" />
                    </Campo>
                  </div>
                </div>
              </div>

              {erro ? (
                <p className="bm-cfg-erro" role="alert">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                  <span>{erro}</span>
                </p>
              ) : (
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="bm-cfg-rotulo">
                      Horários que os pacientes podem marcar{alvo === "padrao" ? "" : ` (${ROTULOS_DIA[alvo as number]})`}: {finais.length}
                    </span>
                    <span className="bm-cfg-texto-2 text-xs">Toque para tirar ou devolver um horário.</span>
                  </div>
                  <div className="bm-cfg-horarios mt-2">
                    {gerados.map((h) => {
                      const fora = excluidos.has(h);
                      return (
                        <button
                          key={h}
                          type="button"
                          onClick={() => alternar(h)}
                          aria-pressed={!fora}
                          aria-label={`${h} ${fora ? "removido" : "incluído"}`}
                          className="bm-cfg-horario"
                        >
                          {h}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="bm-cfg-nota">
                <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                <div className="space-y-1">
                  <p>Os horários de início são gravados no servidor; duração e intervalo ficam salvos neste aparelho. Consultas já marcadas não mudam.</p>
                  <p>{AVISO_HORARIO_VEDADO}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="bm-cfg-vazio mt-4">
              <p className="text-sm leading-relaxed">
                {NOMES_DIA_LONGO[alvo as number]} usa a grade padrão ({listas.padrao.length} horários). Para um dia
                mais curto ou mais longo — sábado de manhã, uma noite estendida — crie a grade própria dele.
              </p>
              <button type="button" onClick={() => setDiferente(true)} className="bm-cfg-botao-sec">
                <Plus className="h-4 w-4" aria-hidden /> Usar horários diferentes neste dia
              </button>
            </div>
          )}
        </section>

        {/* ---------- 3. Pausas semanais ---------- */}
        <section className="bm-cfg-cartao" aria-labelledby="bm-cfg-pausas-titulo">
          <h3 id="bm-cfg-pausas-titulo" className="bm-cfg-titulo">
            <span className="bm-cfg-passo" aria-hidden>3</span> Pausas semanais
          </h3>
          <p className="bm-cfg-texto-2 mt-0.5">
            Um horário fixo sem consultas em um dia da semana, como uma reunião às quartas.
          </p>
          {pausas.length ? (
            <ul className="mt-3 space-y-2" aria-label="Pausas semanais">
              {pausas.map((pa, idx) => (
                <li key={idx} className="bm-cfg-pausa">
                  <select
                    value={pa.dia}
                    onChange={(e) => atualizarPausa(idx, { dia: Number(e.target.value) })}
                    aria-label="Dia da pausa"
                    className="bp-entrada bm-cfg-campo bm-cfg-pausa-dia"
                  >
                    {ORDEM_SEMANA.map((i) => <option key={i} value={i}>{NOMES_DIA_LONGO[i]}</option>)}
                  </select>
                  <input type="time" value={pa.inicio} onChange={(e) => atualizarPausa(idx, { inicio: e.target.value })} aria-label="Início da pausa" className="bp-entrada bm-cfg-campo min-w-0 flex-1" />
                  <span className="bm-cfg-texto-2 text-sm" aria-hidden>até</span>
                  <input type="time" value={pa.fim} onChange={(e) => atualizarPausa(idx, { fim: e.target.value })} aria-label="Fim da pausa" className="bp-entrada bm-cfg-campo min-w-0 flex-1" />
                  <button
                    type="button"
                    onClick={() => setPausas((lista) => lista.filter((_, i) => i !== idx))}
                    aria-label={`Remover pausa de ${NOMES_DIA_LONGO[pa.dia] ?? ""} ${pa.inicio}–${pa.fim}`}
                    className="bm-cfg-remover"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="bm-cfg-texto-2 text-sm mt-3">Nenhuma pausa semanal.</p>
          )}
          {erroPausas ? (
            <p className="bm-cfg-erro mt-3" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              <span>{erroPausas}</span>
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => setPausas((lista) => [...lista, { dia: 1, inicio: "12:00", fim: "13:00" }])}
            className="bm-cfg-botao-sec mt-3"
          >
            <Plus className="h-4 w-4" aria-hidden /> Adicionar pausa
          </button>
          <p className="bm-cfg-texto-2 text-xs mt-2">Gravado no servidor ao salvar — o agendamento bloqueia esses horários.</p>
        </section>

        {/* ---------- Salvar (fixo no rodapé da folha) ---------- */}
        <div className="bm-cfg-rodape">
          {erroSalvar ? (
            <p className="bm-cfg-erro mb-2" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              <span>{erroSalvar}</span>
            </p>
          ) : erro || erroPausas ? (
            <p className="bm-cfg-texto-2 text-xs mb-2 text-center">Corrija o que está em vermelho acima para salvar.</p>
          ) : null}
          <button
            type="button"
            onClick={salvar}
            disabled={Boolean(erro) || Boolean(erroPausas) || gradeEditada.padrao.length === 0 || nadaMudou || cancelandoDia || salvando}
            className="bp-acao bm-cfg-salvar w-full text-sm disabled:opacity-50"
          >
            {salvando ? (
              <>
                <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Salvando…
              </>
            ) : nadaMudou ? (
              "Nada para salvar"
            ) : (
              "Salvar agenda"
            )}
          </button>
        </div>
      </div>

      <div
        role="tabpanel"
        id="bm-cfg-painel-dias"
        aria-labelledby="bm-cfg-aba-dias"
        hidden={aba !== "dias"}
        className="space-y-4"
      >
        <p className="bm-cfg-nota">
          <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <span>Aqui cada ação vale na hora — não precisa salvar. Para mudar os horários da semana, use a aba Horários.</span>
        </p>
        <div className="bm-cfg-cartao">
          <AgendaDoDia medico={medico} onExecutando={setCancelandoDia} />
        </div>
        <div className="bm-cfg-cartao">
          <BloqueioPeriodo onExecutando={setCancelandoDia} />
        </div>
      </div>
    </SheetMedico>
  );
}
