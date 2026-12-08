"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useVoltarFecha } from "./useVoltarFecha";
import { useFocoDialogo } from "./useFocoDialogo";
import { toast } from "sonner";
import {
  Activity,
  CalendarClock,
  Check,
  HeartPulse,
  Pill,
  Plus,
  Scale,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { useBion } from "@/lib/bion-store";
import { calcularImc, faixaImc, formatarAltura, formatarImc, formatarPeso, lerAlturaCm, lerPesoKg, ROTULO_FAIXA_IMC, type FaixaImc } from "@/lib/medidas-paciente";
import { FREQUENCIAS_LEMBRETE, HORA, validarResposta } from "@/lib/saude-paciente";
import { FUSO_CLINICA, partesFusoClinica } from "@/lib/bion-tipos";
import { GraficoLinha } from "./GraficoLinha";

/**
 * Telas de detalhe do app do paciente (abertas ao tocar um card da seção 2):
 *  - "imc": histórico gráfico do índice + atualização de peso e altura;
 *  - "pa":  histórico gráfico da pressão arterial (sistólica/diastólica);
 *  - "lembretes": gestão dos lembretes de medicação.
 */

export type Detalhe = "imc" | "pa" | "lembretes" | null;

// B19: dia/mês no fuso da clínica (America/Sao_Paulo), como o restante do
// app (partesFusoClinica) — não no fuso do dispositivo.
const rotuloCurto = (iso: string) => {
  const d = partesFusoClinica(iso);
  return `${String(d.dia).padStart(2, "0")}/${String(d.mes + 1).padStart(2, "0")}`;
};

const COR_FAIXA_IMC: Record<FaixaImc, string> = {
  abaixo: "text-bion-sea dark:text-[#C4B5FD]",
  normal: "text-emerald-800 dark:text-emerald-200",
  sobrepeso: "text-amber-800 dark:text-amber-200",
  obesidade: "text-red-700 dark:text-red-300",
};

function classificarImc(imc: number): { rotulo: string; cor: string } {
  const faixa = faixaImc(imc);
  return { rotulo: ROTULO_FAIXA_IMC[faixa], cor: COR_FAIXA_IMC[faixa] };
}

function classificarPa(sis: number, dia: number): { rotulo: string } {
  if (sis < 120 && dia < 80) return { rotulo: "Ótima" };
  if (sis < 130 && dia < 85) return { rotulo: "Normal" };
  if (sis < 140 && dia < 90) return { rotulo: "Limítrofe" };
  if (sis < 160 && dia < 100) return { rotulo: "Hipertensão estágio 1" };
  if (sis < 180 && dia < 110) return { rotulo: "Hipertensão estágio 2" };
  return { rotulo: "Hipertensão estágio 3" };
}

function Envolver({
  titulo,
  descricao,
  onFechar,
  children,
}: {
  titulo: string;
  descricao: string;
  onFechar: () => void;
  children: React.ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useVoltarFecha(true, onFechar);
  useFocoDialogo(true, onFechar, rootRef);
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
    };
  }, []);

  return (
    <div ref={rootRef} className="bp2-detalhe bp2-v2 absolute inset-0 z-50 overflow-y-auto bp-coluna" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="min-h-full bp-painel">
        <div className="mx-auto w-full max-w-xl px-5 bp-safe-top pb-16">
          <div className="flex items-start justify-between gap-4 pt-2">
            <div>
              <h2 className="text-xl font-bold text-bion-ink dark:text-bion-paper">{titulo}</h2>
              <p className="text-sm text-bion-ink/75 dark:text-bion-paper/75">{descricao}</p>
            </div>
            <button type="button"
              onClick={onFechar}
              aria-label="Fechar detalhe"
              className="mt-1 rounded-full p-2.5 bp-glass text-bion-ink dark:text-bion-paper shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="mt-5 space-y-4">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Nome do campo em minúsculas, preservando a unidade (mmHg, kg, cm). */
function rotuloAvisoMedicao(rotulo: string): string {
  const unidade = rotulo.match(/\s*\([^)]+\)\s*$/);
  if (!unidade || unidade.index === undefined) return rotulo.toLocaleLowerCase("pt-BR");
  return `${rotulo.slice(0, unidade.index).toLocaleLowerCase("pt-BR")}${unidade[0]}`;
}

function FormMedicao({
  campos,
  aoSalvar,
  enviando,
  rotuloBotao,
}: {
  campos: { id: string; rotulo: string; placeholder: string; min: number; max: number; passo: number; valorAtual?: number }[];
  /** M1: devolve true só quando o servidor confirmou — aí o formulário volta aos valores atuais. */
  aoSalvar: (valores: number[]) => Promise<boolean>;
  enviando: boolean;
  rotuloBotao: string;
}) {
  // C21: campo com `valorAtual` NASCE preenchido com ele (o valor atual
  // vale como valor) — antes era só placeholder e, para atualizar só o
  // peso, o paciente era obrigado a redigitar a altura, e vice-versa.
  const iniciais = () =>
    Object.fromEntries(campos.map((c) => [c.id, c.valorAtual !== undefined ? String(c.valorAtual) : ""]));
  const [valores, setValores] = useState<Record<string, string>>(iniciais);
  const [erro, setErro] = useState<{ id: string; texto: string } | null>(null);

  return (
    <div className="bp-glass bpp-animar p-5">
      <div className="grid grid-cols-2 gap-3">
        {campos.map((c) => (
          <label key={c.id} className="block">
            <span className="text-xs font-semibold text-bion-ink/75 dark:text-bion-paper/75">{c.rotulo}</span>
            <input
              id={c.id}
              type="number"
              inputMode="decimal"
              min={c.min}
              max={c.max}
              step={c.passo}
              placeholder={c.placeholder}
              value={valores[c.id] ?? ""}
              aria-invalid={erro?.id === c.id || undefined}
              aria-describedby={erro?.id === c.id ? `erro-medicao-${c.id}` : undefined}
              onChange={(e) => {
                setErro(null);
                setValores((v) => ({ ...v, [c.id]: e.target.value }));
              }}
              className={`bp-entrada mt-1 w-full px-4 py-3 text-sm font-semibold${erro?.id === c.id ? " !border-red-600 dark:!border-red-400" : ""}`}
            />
          </label>
        ))}
      </div>
      {erro ? (
        <p id={`erro-medicao-${erro.id}`} role="alert" className="mt-3 text-xs font-semibold text-red-700 dark:text-red-300">
          {erro.texto}
        </p>
      ) : null}
      <button type="button"
        onClick={async () => {
          if (enviando) return;
          const nums: number[] = [];
          for (const c of campos) {
            const n = Number((valores[c.id] ?? "").replace(",", "."));
            if (!valores[c.id] || !Number.isFinite(n) || n < c.min || n > c.max) {
              // Aviso no próprio formulário: o toast no topo cobria o título da tela.
              setErro({
                id: c.id,
                texto: `Confira ${rotuloAvisoMedicao(c.rotulo)} (entre ${c.min} e ${c.max}).`,
              });
              return;
            }
            nums.push(n);
          }
          setErro(null);
          // M1: em falha os valores digitados continuam no formulário.
          if (await aoSalvar(nums)) setValores(iniciais());
        }}
        disabled={enviando}
        className="bp-acao w-full mt-4 py-3 text-sm inline-flex items-center justify-center gap-2"
      >
        <Check className="w-4 h-4" />
        {enviando ? "Salvando..." : rotuloBotao}
      </button>
    </div>
  );
}

/* ------------------------------- IMC ---------------------------------- */

function DetalheImc({ onFechar }: { onFechar: () => void }) {
  const { medicoes, pacientePerfil, registrarMedicao } = useBion();
  const [enviando, setEnviando] = useState(false);

  const alturas = useMemo(
    () => medicoes.filter((m) => m.tipo === "altura").sort((a, b) => a.criadoEm.localeCompare(b.criadoEm)),
    [medicoes],
  );
  const pesos = useMemo(
    () => medicoes.filter((m) => m.tipo === "peso").sort((a, b) => a.criadoEm.localeCompare(b.criadoEm)),
    [medicoes],
  );

  // M3: perfil lido de forma tolerante (legado "62 kg" / "1,68 m") em kg / cm.
  const alturaAtual = alturas.at(-1)?.valor1 ?? lerAlturaCm(pacientePerfil?.altura) ?? undefined;
  const pesoAtual = pesos.at(-1)?.valor1 ?? lerPesoKg(pacientePerfil?.peso) ?? undefined;

  const serieImc = useMemo(() => {
    return pesos
      .map((p) => {
        // B18: só a altura registrada ATÉ a data do peso — sem altura da
        // época, o ponto é descartado (a lista ao lado faz o mesmo); usar a
        // altura atual recalculava o passado com a altura de hoje.
        const alturaCm = alturas.filter((a) => a.criadoEm <= p.criadoEm).at(-1)?.valor1;
        if (!alturaCm) return null;
        const imc = p.valor1 / Math.pow(alturaCm / 100, 2);
        return { valor: Math.round(imc * 10) / 10, rotulo: rotuloCurto(p.criadoEm) };
      })
      .filter((x): x is { valor: number; rotulo: string } => x !== null)
      .slice(-12);
  }, [pesos, alturas]);

  const imcAtual = calcularImc(pesoAtual, alturaAtual);
  const classe = imcAtual ? classificarImc(imcAtual) : null;

  return (
    <Envolver titulo="Índice de Massa Corporal" descricao="Histórico, classificação e atualização de peso e altura" onFechar={onFechar}>
      <div className="bp-glass p-5 text-center">
        {imcAtual ? (
          <>
            <div className="text-4xl font-black text-bion-ink dark:text-bion-paper">{formatarImc(imcAtual)}</div>
            <div className={`text-sm font-semibold mt-1 ${classe?.cor}`}>{classe?.rotulo}</div>
            <div className="text-xs text-bion-ink/75 dark:text-bion-paper/75 mt-1">
              {formatarPeso(pesoAtual)} · {formatarAltura(alturaAtual)}
            </div>
          </>
        ) : (
          <p className="text-sm text-bion-ink/75 dark:text-bion-paper/75">
            Registre peso e altura para calcular seu IMC.
          </p>
        )}
      </div>

      {serieImc.length > 1 && (
        <div className="bp-glass p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-bion-ink dark:text-bion-paper mb-2">
            <TrendingUp className="w-4 h-4" /> Evolução do IMC
          </div>
          <GraficoLinha
            ariaLabel="Gráfico da evolução do IMC"
            series={[{ pontos: serieImc, cor: "var(--bpp-grafico-linha)", area: true }]}
            refMin={18.5}
            refMax={24.9}
          />
        </div>
      )}

      <FormMedicao
        // Remonta quando os valores atuais mudam (ex.: após salvar), para
        // o formulário nascer com os atuais mais recentes.
        key={`${pesoAtual ?? ""}|${alturaAtual ?? ""}`}
        campos={[
          { id: "peso", rotulo: "Peso (kg)", placeholder: pesoAtual ? String(pesoAtual) : "70", min: 20, max: 400, passo: 0.1, valorAtual: pesoAtual },
          { id: "altura", rotulo: "Altura (cm)", placeholder: alturaAtual ? String(alturaAtual) : "170", min: 50, max: 250, passo: 1, valorAtual: alturaAtual },
        ]}
        aoSalvar={async ([peso, altura]) => {
          // M1: sucesso só quando o servidor confirmou as duas medições.
          setEnviando(true);
          const okPeso = await registrarMedicao("peso", peso);
          const okAltura = okPeso ? await registrarMedicao("altura", altura) : false;
          setEnviando(false);
          if (okPeso && okAltura) {
            toast.success("Medições atualizadas.");
            return true;
          }
          if (okPeso) toast.warning("O peso foi salvo, mas a altura não. Tente salvar a altura de novo.");
          return false;
        }}
        enviando={enviando}
        rotuloBotao="Atualizar peso e altura"
      />

      {pesos.length > 0 && (
        <div className="bp-glass p-5">
          <h3 className="text-sm font-bold text-bion-ink dark:text-bion-paper mb-3">Histórico</h3>
          <ul className="space-y-2 max-h-64 overflow-y-auto bp-coluna">
            {[...pesos].reverse().map((p) => {
              const altura = alturas.filter((a) => a.criadoEm <= p.criadoEm).at(-1)?.valor1;
              const imc = altura ? p.valor1 / Math.pow(altura / 100, 2) : null;
              return (
                <li key={p.id} className="flex items-center justify-between text-sm text-bion-ink dark:text-bion-paper">
                  <span className="flex items-center gap-2">
                    <Scale className="w-4 h-4 opacity-80" /> {rotuloCurto(p.criadoEm)}
                  </span>
                  <span className="font-semibold">
                    {formatarPeso(p.valor1)}{imc ? ` · IMC ${formatarImc(imc)}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Envolver>
  );
}

/* --------------------------- Pressão arterial -------------------------- */

function DetalhePa({ onFechar }: { onFechar: () => void }) {
  const { medicoes, registrarMedicao } = useBion();
  const [enviando, setEnviando] = useState(false);
  const pas = useMemo(
    () => medicoes.filter((m) => m.tipo === "pa").sort((a, b) => a.criadoEm.localeCompare(b.criadoEm)),
    [medicoes],
  );
  const atual = pas.at(-1);
  // M18: sem diastólica a PA está incompleta e NÃO é classificada — antes
  // `valor2 ?? 0` inventava uma classificação (ex.: 180/0 = "estágio 2").
  const classe = atual && atual.valor2 !== undefined ? classificarPa(atual.valor1, atual.valor2) : null;

  return (
    <Envolver titulo="Pressão Arterial" descricao="Histórico gráfico e registro de novas medições" onFechar={onFechar}>
      <div className="bp-glass p-5 text-center">
        {atual ? (
          <>
            <div className="text-4xl font-black text-bion-ink dark:text-bion-paper">
              {atual.valor1}
              <span className="text-2xl opacity-80">/</span>
              {atual.valor2 ?? "—"}
            </div>
            <div className="text-sm font-semibold mt-1 text-bion-ink/75 dark:text-bion-paper/75">
              {classe ? `${classe.rotulo} · mmHg` : "mmHg"}
            </div>
          </>
        ) : (
          <p className="text-sm text-bion-ink/75 dark:text-bion-paper/75">Registre sua primeira medição.</p>
        )}
      </div>

      {pas.length > 1 && (
        <div className="bp-glass p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-bion-ink dark:text-bion-paper mb-2">
            <HeartPulse className="w-4 h-4" /> Evolução da pressão
          </div>
          <GraficoLinha
            ariaLabel="Gráfico da evolução da pressão arterial"
            series={[
              {
                pontos: pas.map((p) => ({ valor: p.valor1, rotulo: rotuloCurto(p.criadoEm) })),
                cor: "var(--bpp-grafico-linha)",
                area: true,
                // Referência da sistólica. A diastólica tem a própria faixa:
                // uma faixa única de 70–120 escondia diastólica alta como "normal".
                faixa: { min: 90, max: 120 },
              },
              ...(pas.some((p) => p.valor2 !== undefined)
                ? [
                    {
                      // M18: sem valor2 o ponto é omitido (null) — antes a
                      // diastólica era plotada igual à sistólica.
                      pontos: pas.map((p) => ({ valor: p.valor2 ?? null, rotulo: rotuloCurto(p.criadoEm) })),
                      cor: "var(--bpp-grafico-alerta)",
                      faixa: { min: 60, max: 80 },
                    },
                  ]
                : []),
            ]}
          />
          <div className="flex gap-4 justify-center text-xs text-bion-ink/75 dark:text-bion-paper/75 mt-2">
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[var(--bpp-grafico-linha)] inline-block" /> Sistólica</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[var(--bpp-grafico-alerta)] inline-block" /> Diastólica</span>
          </div>
        </div>
      )}

      <FormMedicao
        campos={[
          { id: "sis", rotulo: "Sistólica (mmHg)", placeholder: atual ? String(atual.valor1) : "120", min: 50, max: 300, passo: 1 },
          { id: "dia", rotulo: "Diastólica (mmHg)", placeholder: atual?.valor2 ? String(atual.valor2) : "80", min: 30, max: 200, passo: 1 },
        ]}
        aoSalvar={async ([sis, dia]) => {
          // M18: o FormMedicao valida as faixas isoladas; o cruzamento
          // (diastólica < sistólica) é o de validarResposta — a mesma regra
          // do fluxo de pedidos do médico e da API /api/medicoes. Sem isso,
          // uma PA invertida (80/120) era gravada e classificada.
          const v = validarResposta(["pressao"], { sistolica: sis, diastolica: dia });
          if (!v.ok) {
            toast.error(v.erro);
            return false;
          }
          setEnviando(true);
          const ok = await registrarMedicao("pa", sis, dia);
          setEnviando(false);
          if (ok) toast.success("Pressão registrada.");
          return ok;
        }}
        enviando={enviando}
        rotuloBotao="Registrar pressão"
      />

      {pas.length > 0 && (
        <div className="bp-glass p-5">
          <h3 className="text-sm font-bold text-bion-ink dark:text-bion-paper mb-3">Histórico</h3>
          <ul className="space-y-2 max-h-64 overflow-y-auto bp-coluna">
            {[...pas].reverse().map((p) => (
              <li key={p.id} className="flex items-center justify-between text-sm text-bion-ink dark:text-bion-paper">
                <span className="flex items-center gap-2">
                  <Activity className="w-4 h-4 opacity-80" /> {rotuloCurto(p.criadoEm)}
                </span>
                <span className="font-semibold">
                  {p.valor1}/{p.valor2 ?? "—"} mmHg
                  {p.valor2 !== undefined ? ` · ${classificarPa(p.valor1, p.valor2).rotulo}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Envolver>
  );
}

/* ------------------------------ Lembretes ------------------------------ */

function DetalheLembretes({ onFechar }: { onFechar: () => void }) {
  const { lembretes, adicionarLembrete, alternarLembrete, removerLembrete } = useBion();
  const [titulo, setTitulo] = useState("");
  const [horario, setHorario] = useState("");
  // A15: este campo é a FREQUÊNCIA ("1x ao dia") — o nome do remédio é o
  // `titulo`. Antes a frequência era gravada também como `medicamento`.
  const [frequencia, setFrequencia] = useState<string>(FREQUENCIAS_LEMBRETE[0]);
  const [criando, setCriando] = useState(false);
  // B19: dia da semana no fuso da clínica, não no do dispositivo.
  const hoje = new Date().toLocaleDateString("pt-BR", { weekday: "long", timeZone: FUSO_CLINICA });

  return (
    <Envolver titulo="Lembretes de medicação" descricao={`Agenda de hoje e rotina completa · ${hoje}`} onFechar={onFechar}>
      <div className="bp-glass p-5 space-y-3">
        <h3 className="text-sm font-bold text-bion-ink dark:text-bion-paper flex items-center gap-2">
          <Pill className="w-4 h-4" /> Adicionar lembrete
        </h3>
        <input
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder="Nome (ex.: Losartana 50mg)"
          aria-label="Nome do lembrete"
          className="bp-entrada w-full px-4 py-3 text-sm"
        />
        <div className="grid grid-cols-2 gap-3">
          <input
            value={horario}
            onChange={(e) => setHorario(e.target.value)}
            placeholder="Horário (08:00)"
            aria-label="Horário do lembrete"
            className="bp-entrada w-full px-4 py-3 text-sm"
          />
          <select
            value={frequencia}
            onChange={(e) => setFrequencia(e.target.value)}
            aria-label="Frequência do lembrete"
            className="bp-entrada w-full px-4 py-3 text-sm"
          >
            {FREQUENCIAS_LEMBRETE.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </div>
        <button type="button"
          disabled={criando}
          onClick={async () => {
            // B16: HORA do padrão do app (saude-paciente) — a regex fraca
            // anterior aceitava "99:99"/"27:70", que nunca disparam.
            if (!titulo.trim() || !HORA.test(horario.trim())) {
              toast.error("Informe o nome e o horário válido (ex.: 08:00).");
              return;
            }
            // A15: `medicamento` é o NOME do remédio (o título) — é por ele
            // que "Medicamentos em uso" casa o lembrete; a frequência vai
            // só em `frequencia`. A8: campos só são limpos e o sucesso só
            // aparece com a confirmação do servidor.
            setCriando(true);
            const ok = await adicionarLembrete({
              titulo: titulo.trim(),
              horario: horario.trim(),
              tipo: "Medicação",
              frequencia: frequencia || FREQUENCIAS_LEMBRETE[0],
              medicamento: titulo.trim(),
            });
            setCriando(false);
            if (!ok) return;
            setTitulo("");
            setHorario("");
            setFrequencia(FREQUENCIAS_LEMBRETE[0]);
            toast.success("Lembrete criado.");
          }}
          className="bp-acao w-full py-3 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" /> {criando ? "Criando…" : "Criar lembrete"}
        </button>
      </div>

      <div className="bp-glass p-5">
        <h3 className="text-sm font-bold text-bion-ink dark:text-bion-paper mb-3">Rotina</h3>
        {lembretes.length === 0 ? (
          <p className="text-sm text-bion-ink/75 dark:text-bion-paper/75">
            Nenhum lembrete ainda. Crie o primeiro acima.
          </p>
        ) : (
          <ul className="space-y-2">
            {[...lembretes]
              .sort((a, b) => a.horario.localeCompare(b.horario))
              .map((l) => (
                <li
                  key={l.id}
                  className="flex items-center gap-3 rounded-2xl bg-white/50 dark:bg-white/5 px-4 py-3"
                >
                  {/* M-26: círculo de 28 px com área de toque de 44 px ao redor. */}
                  <button type="button"
                    onClick={() => alternarLembrete(l.id)}
                    aria-label={l.feito ? `Desmarcar ${l.titulo}` : `Marcar ${l.titulo} como tomado`}
                    aria-pressed={l.feito}
                    className="flex h-11 w-11 shrink-0 items-center justify-center"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-7 h-7 rounded-full border-2 inline-flex items-center justify-center transition ${
                        l.feito
                          ? "bg-emerald-700 border-emerald-700 text-white"
                          : "border-bion-ink/60 dark:border-bion-paper/60 text-transparent"
                      }`}
                    >
                      <Check className="w-4 h-4" />
                    </span>
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm font-semibold truncate ${l.feito ? "line-through opacity-80" : ""} text-bion-ink dark:text-bion-paper`}>
                      {l.titulo}
                    </div>
                    <div className="text-xs text-bion-ink/75 dark:text-bion-paper/75 flex items-center gap-1">
                      <CalendarClock className="w-3 h-3" /> {l.horario} · {l.frequencia}
                    </div>
                  </div>
                  <button type="button"
                    onClick={() => removerLembrete(l.id)}
                    aria-label={`Remover ${l.titulo}`}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-bion-ink/75 dark:text-bion-paper/75 hover:text-red-700 dark:hover:text-red-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
          </ul>
        )}
      </div>
    </Envolver>
  );
}

export function DetalheMedicao({ detalhe, onFechar }: { detalhe: Detalhe; onFechar: () => void }) {
  if (detalhe === "imc") return <DetalheImc onFechar={onFechar} />;
  if (detalhe === "pa") return <DetalhePa onFechar={onFechar} />;
  if (detalhe === "lembretes") return <DetalheLembretes onFechar={onFechar} />;
  return null;
}
