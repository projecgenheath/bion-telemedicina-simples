"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import {
  alergiasValidas,
  textoAlertaPrescricao,
  verificarPrescricao,
  type MedicamentoEmUsoResumo,
} from "@/lib/seguranca-prescricao";
import { buscarMedicamentos, type SugestaoMedicamento } from "@/lib/catalogo-medicamentos";
import {
  kitDoFormulario,
  kitsVisiveis,
  pacoteDoFormulario,
  pacotesVisiveis,
  removerItemKit,
  salvarKitReceita,
  salvarPacoteExames,
  type KitReceita,
  type PacoteExames,
} from "@/lib/kits-prescricao";
import { useBancoKitsConta } from "./useAtalhosConta";

/**
 * Prescrição assistida (melhorias nº 14–16 da auditoria médica), usada nas
 * DUAS superfícies de emissão do médico: a folha EmitirDocumentoSheet e o
 * modal de receita/exame da sala (ChamadaMedico). Concentra:
 *  - dados de segurança do paciente (alergias + medicamentos em uso);
 *  - banner de alergias e alertas textuais NÃO bloqueantes (fase 1);
 *  - campo de medicamento com busca (frequentes do médico + catálogo);
 *  - kits de receita e pacotes de exames da conta do médico.
 */

export type DadosSegurancaPaciente = {
  alergias: string[];
  medicamentosEmUso: MedicamentoEmUsoResumo[];
};

/**
 * Alergias e medicamentos em uso do paciente da consulta, pelo MESMO
 * caminho que a sala já usa para o cartão clínico (GET da evolução).
 * Sem consulta identificada ou com qualquer falha, devolve null e a
 * emissão segue sem o apoio — nunca um erro inventado na tela.
 */
export function useDadosSegurancaPaciente(consultaId?: string | null): DadosSegurancaPaciente | null {
  const [dados, setDados] = useState<DadosSegurancaPaciente | null>(null);
  // Sem consulta identificada não há dados de segurança: limpa durante a
  // renderização (sem efeito em cascata). Enquanto houver consulta, vale o
  // último resultado carregado, como antes.
  if (!consultaId && dados !== null) setDados(null);
  useEffect(() => {
    if (!consultaId) return;
    let vivo = true;
    fetch(`/api/medico/consultas/${encodeURIComponent(consultaId)}/evolucao`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (j: { paciente?: { alergias?: string[] }; medicamentosEmUso?: { nome: string; dose?: string | null }[] } | null) => {
          if (!vivo || !j?.paciente) return;
          setDados({
            alergias: j.paciente.alergias ?? [],
            medicamentosEmUso: (j.medicamentosEmUso ?? []).map((m) => ({ nome: m.nome, dose: m.dose ?? null })),
          });
        },
      )
      .catch(() => {
        /* apoio à decisão: sem os dados, a emissão segue como hoje */
      });
    return () => {
      vivo = false;
    };
  }, [consultaId]);
  return dados;
}

/** Faixa de alergias do paciente, visível enquanto prescreve. */
export function BannerAlergias({ alergias }: { alergias: string[] | null | undefined }) {
  if (alergias === null || alergias === undefined) return null;
  const validas = alergiasValidas(alergias);
  if (!validas.length) {
    return <p className="text-xs opacity-70">Alergias: nenhuma registrada.</p>;
  }
  return (
    <div className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-400/40 px-3 py-2 text-xs text-red-700 dark:text-red-300" role="note">
      <TriangleAlert className="w-4 h-4 shrink-0 mt-px" />
      <span>
        <span className="font-bold">Alergias registradas: </span>
        {validas.join(", ")}. O aviso compara o nome do remédio com estas alergias e com o que o paciente já usa. Não bloqueia a receita e não consulta interação entre remédios.
      </span>
    </div>
  );
}

/**
 * Alertas textuais da prescrição em curso (melhoria nº 14, fase 1):
 * conflito possível com alergia registrada e duplicidade com medicamento
 * em uso. NÃO bloqueiam: o médico lê e decide.
 */
export function AlertasPrescricao({
  medicamento,
  dados,
}: {
  medicamento: string;
  dados: DadosSegurancaPaciente | null;
}) {
  const alertas = useMemo(
    () => (dados ? verificarPrescricao(medicamento, dados.alergias, dados.medicamentosEmUso) : []),
    [medicamento, dados],
  );
  if (!alertas.length) return null;
  return (
    <div className="space-y-2">
      {alertas.map((a, i) => {
        const texto = textoAlertaPrescricao(a);
        const grave = a.tipo === "alergia";
        return (
          <div
            key={i}
            className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
              grave
                ? "bg-red-500/10 border border-red-400/40 text-red-700 dark:text-red-300"
                : "bg-amber-500/10 border border-amber-400/40 text-amber-700 dark:text-amber-300"
            }`}
            role="alert"
          >
            <TriangleAlert className="w-4 h-4 shrink-0 mt-px" />
            <span>
              <span className="font-bold">{texto.titulo} </span>
              {texto.detalhe}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Campo de medicamento com busca (melhoria nº 15): sugestões dos
 * frequentes do próprio médico primeiro e do catálogo local depois;
 * selecionar preenche o nome e sugere posologia/duração (editáveis) e
 * marca o controlado quando o item é controlado.
 */
export function CampoMedicamentoBusca({
  valor,
  onChange,
  onSelecionar,
  frequentes,
  className,
  placeholder,
  ariaLabel,
  maxLength,
  required,
}: {
  valor: string;
  onChange: (v: string) => void;
  onSelecionar: (s: SugestaoMedicamento) => void;
  frequentes: SugestaoMedicamento[];
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  maxLength?: number;
  required?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  // M-11: a lista só aceitava mouse. Setas + Enter navegam e escolhem.
  const [ativo, setAtivo] = useState(-1);
  const listaId = useId();
  const sugestoes = useMemo(() => buscarMedicamentos(valor, frequentes), [valor, frequentes]);
  const mostrar = aberto && sugestoes.length > 0;
  const escolher = (i: number) => {
    const s = sugestoes[i];
    if (!s) return;
    onSelecionar(s);
    setAberto(false);
    setAtivo(-1);
  };
  return (
    <div className="relative">
      <input
        value={valor}
        onChange={(e) => {
          onChange(e.target.value);
          setAberto(true);
          setAtivo(-1);
        }}
        onFocus={() => setAberto(true)}
        onBlur={() => {
          setAberto(false);
          setAtivo(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAberto(true);
            setAtivo((i) => (sugestoes.length ? Math.min(i + 1, sugestoes.length - 1) : -1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAtivo((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && mostrar && ativo >= 0) {
            e.preventDefault();
            escolher(ativo);
          } else if (e.key === "Escape") {
            setAberto(false);
            setAtivo(-1);
          }
        }}
        className={className}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={mostrar}
        aria-controls={listaId}
        aria-autocomplete="list"
        aria-activedescendant={mostrar && ativo >= 0 ? `${listaId}-${ativo}` : undefined}
        maxLength={maxLength}
        required={required}
        autoComplete="off"
      />
      {mostrar ? (
        <ul
          id={listaId}
          role="listbox"
          aria-label="Sugestões de medicamento"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-bion-ink/15 dark:border-white/15 bg-white dark:bg-zinc-900 shadow-xl py-1"
        >
          {sugestoes.map((s, i) => (
            <li
              key={`${s.fonte}-${s.nome}-${i}`}
              id={`${listaId}-${i}`}
              role="option"
              aria-selected={ativo === i}
              className={ativo === i ? "bg-bion-ink/5 dark:bg-white/10" : undefined}
            >
              <button
                type="button"
                tabIndex={-1}
                className="w-full text-left px-3 py-2 hover:bg-bion-ink/5 dark:hover:bg-white/10"
                onMouseDown={(e) => {
                  // mousedown (não click): chega antes do blur do campo.
                  e.preventDefault();
                  escolher(i);
                }}
              >
                <span className="flex items-center gap-2 text-sm font-semibold">
                  {s.nome}
                  {s.fonte === "frequente" ? (
                    <span className="text-[10px] font-bold uppercase tracking-wide rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-px">
                      Seu frequente{s.vezes ? ` · ${s.vezes}×` : ""}
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold uppercase tracking-wide rounded-full bg-bion-ink/10 dark:bg-white/10 px-2 py-px opacity-80">
                      Catálogo
                    </span>
                  )}
                  {s.controlado ? (
                    <span className="text-[10px] font-bold uppercase tracking-wide rounded-full bg-red-500/15 text-red-700 dark:text-red-300 px-2 py-px">
                      Controlado
                    </span>
                  ) : null}
                </span>
                {s.posologia ? <span className="block text-xs opacity-70 mt-0.5">{s.posologia}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function useBancoKits(medicoId: string) {
  return useBancoKitsConta(medicoId);
}

function avisoSalvo(enviou: boolean, oQue: string) {
  if (enviou) toast.success(`${oQue} salvo na sua conta`);
  else toast.success(`${oQue} salvo neste aparelho`, { description: "A conta não atualizou agora. Tente de novo com rede." });
}

/** L-10: apagar kit/pacote não dava retorno nenhum — o chip sumia sem aviso. */
function avisoRemovido(enviou: boolean, oQue: string) {
  if (enviou) toast.success(`${oQue} removido da sua conta`);
  else toast.success(`${oQue} removido neste aparelho`, { description: "A conta não atualizou agora. Tente de novo com rede." });
}

function ChipModelo({
  rotulo,
  detalhe,
  exemplo,
  onAplicar,
  onRemover,
}: {
  rotulo: string;
  detalhe: string;
  exemplo?: boolean;
  onAplicar: () => void;
  onRemover: () => void;
}) {
  return (
    <span className="inline-flex items-stretch rounded-full border border-bion-ink/15 dark:border-white/15 overflow-hidden">
      <button type="button" onClick={onAplicar} className="px-3 py-1.5 text-left hover:bg-bion-ink/5 dark:hover:bg-white/10" title={detalhe}>
        <span className="block text-xs font-semibold leading-tight">{rotulo}</span>
        <span className="block text-[11px] opacity-70 leading-tight max-w-52 truncate">{detalhe}</span>
      </button>
      <button
        type="button"
        onClick={onRemover}
        className="px-1.5 text-red-600 dark:text-red-400 hover:bg-red-500/10"
        title={exemplo ? "Ocultar este exemplo" : "Apagar este modelo"}
        aria-label={`Remover modelo ${rotulo}`}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </span>
  );
}

function LinhaSalvarModelo({
  rotuloBotao,
  aberto,
  setAberto,
  nome,
  setNome,
  onSalvar,
  erro,
}: {
  rotuloBotao: string;
  aberto: boolean;
  setAberto: (v: boolean) => void;
  nome: string;
  setNome: (v: string) => void;
  onSalvar: () => void;
  erro: string | null;
}) {
  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className="inline-flex items-center gap-1 text-xs font-bold text-primary">
        <Plus className="w-3.5 h-3.5" /> {rotuloBotao}
      </button>
    );
  }
  return (
    <span className="flex flex-col gap-1 w-full">
      <span className="flex items-center gap-2">
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Nome do modelo (ex.: Sinusite — amoxicilina)"
          maxLength={60}
          className="flex-1 min-w-0 rounded-lg border border-bion-ink/20 dark:border-white/20 bg-transparent px-2.5 py-1.5 text-xs"
          aria-label="Nome do modelo"
        />
        <button type="button" onClick={onSalvar} className="text-xs font-bold text-primary shrink-0">
          Salvar
        </button>
        <button
          type="button"
          onClick={() => setAberto(false)}
          className="text-xs font-bold opacity-70 shrink-0"
        >
          Cancelar
        </button>
      </span>
      {erro ? (
        <span className="text-xs font-semibold text-red-700 dark:text-red-300" role="alert">
          {erro}
        </span>
      ) : null}
    </span>
  );
}

const NOTA_APARELHO = "Kits e pacotes ficam na sua conta. Sem rede, ficam neste aparelho até sincronizar.";

/** Kits de receita: aplicar com 1 toque e salvar o formulário atual. */
export function SecaoKitsReceita({
  medicoId,
  atual,
  onAplicar,
}: {
  medicoId: string;
  atual: { medicamento: string; posologia: string; duracao: string; controlado: boolean };
  onAplicar: (kit: KitReceita) => void;
}) {
  const { banco, persistir } = useBancoKits(medicoId);
  const [salvando, setSalvando] = useState(false);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const kits = kitsVisiveis(banco);

  const salvar = async () => {
    const kit = kitDoFormulario({ nome, ...atual });
    if (!kit) {
      setErro("Preencha medicamento, posologia e duração, e dê um nome ao kit.");
      return;
    }
    const enviou = await persistir((atualBanco) => salvarKitReceita(atualBanco, kit));
    setNome("");
    setErro(null);
    setSalvando(false);
    avisoSalvo(enviou, "Kit");
  };

  return (
    <div className="rounded-2xl border border-bion-ink/10 dark:border-white/10 px-3 py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-bold uppercase tracking-wider opacity-75">Kits de receita</span>
        <LinhaSalvarModelo
          rotuloBotao="Salvar atual como kit"
          aberto={salvando}
          setAberto={(v) => {
            setSalvando(v);
            setErro(null);
          }}
          nome={nome}
          setNome={setNome}
          onSalvar={salvar}
          erro={erro}
        />
      </div>
      {kits.length ? (
        <div className="flex flex-wrap gap-1.5">
          {kits.map((k) => (
            <ChipModelo
              key={k.id}
              rotulo={k.nome}
              detalhe={`${k.medicamento} — ${k.posologia}`}
              exemplo={k.exemplo}
              onAplicar={() => onAplicar(k)}
              onRemover={() =>
                void persistir((atualBanco) => removerItemKit(atualBanco, k.id)).then((ok) => avisoRemovido(ok, "Kit"))
              }
            />
          ))}
        </div>
      ) : (
        <p className="text-xs opacity-70">Nenhum kit. Preencha a receita e salve como kit para reaplicar com 1 toque.</p>
      )}
      <p className="text-[11px] opacity-75">{NOTA_APARELHO}</p>
    </div>
  );
}

/** Pacotes de exames: idem, para a solicitação de exames. */
export function SecaoPacotesExames({
  medicoId,
  atualExames,
  onAplicar,
}: {
  medicoId: string;
  atualExames: string;
  onAplicar: (pacote: PacoteExames) => void;
}) {
  const { banco, persistir } = useBancoKits(medicoId);
  const [salvando, setSalvando] = useState(false);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const pacotes = pacotesVisiveis(banco);

  const salvar = async () => {
    const pacote = pacoteDoFormulario({ nome, exames: atualExames });
    if (!pacote) {
      setErro("Preencha a lista de exames e dê um nome ao pacote.");
      return;
    }
    const enviou = await persistir((atualBanco) => salvarPacoteExames(atualBanco, pacote));
    setNome("");
    setErro(null);
    setSalvando(false);
    avisoSalvo(enviou, "Pacote");
  };

  return (
    <div className="rounded-2xl border border-bion-ink/10 dark:border-white/10 px-3 py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-bold uppercase tracking-wider opacity-75">Pacotes de exames</span>
        <LinhaSalvarModelo
          rotuloBotao="Salvar atual como pacote"
          aberto={salvando}
          setAberto={(v) => {
            setSalvando(v);
            setErro(null);
          }}
          nome={nome}
          setNome={setNome}
          onSalvar={salvar}
          erro={erro}
        />
      </div>
      {pacotes.length ? (
        <div className="flex flex-wrap gap-1.5">
          {pacotes.map((p) => (
            <ChipModelo
              key={p.id}
              rotulo={p.nome}
              detalhe={p.exames}
              exemplo={p.exemplo}
              onAplicar={() => onAplicar(p)}
              onRemover={() =>
                void persistir((atualBanco) => removerItemKit(atualBanco, p.id)).then((ok) => avisoRemovido(ok, "Pacote"))
              }
            />
          ))}
        </div>
      ) : (
        <p className="text-xs opacity-70">Nenhum pacote. Preencha os exames e salve como pacote para reaplicar com 1 toque.</p>
      )}
      <p className="text-[11px] opacity-75">{NOTA_APARELHO}</p>
    </div>
  );
}
