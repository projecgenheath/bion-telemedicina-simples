"use client";

/**
 * Gráfico de linha leve (SVG puro, sem dependências) usado nos cards e
 * detalhes do app do paciente. Suporta múltiplas séries e faixa de referência.
 * Cores via `style` (aceitam var(--bpp-grafico-*) do paciente.css, que mudam
 * entre Clean e Dark). Rótulos com fontSize 14 no viewBox de 320 → ≥ 12 px
 * nos cartões do celular.
 */

export type PontoGrafico = { valor: number; rotulo: string };

/** Ponto de série: `valor: null` = medição sem aquele valor (ex.: PA sem
 *  diastólica) — o ponto é omitido da linha SEM deslocar os demais, em vez
 *  de inventar um valor (M18). */
export type PontoSerie = { valor: number | null; rotulo: string };

export type SerieGrafico = {
  pontos: PontoSerie[];
  cor: string;
  area?: boolean;
  /**
   * Faixa de referência DESTA série (ex.: sistólica 90–120 e diastólica
   * 60–80 na mesma medição de pressão). Antes havia uma faixa única para o
   * gráfico inteiro: a de 70–120 pintava a diastólica de 110 como "normal".
   */
  faixa?: { min: number; max: number };
};

type Props = {
  series: SerieGrafico[];
  refMin?: number;
  refMax?: number;
  altura?: number;
  corEixo?: string;
  ariaLabel: string;
  /**
   * M-34: quando o gráfico está dentro de um botão, o leitor de tela ignora o
   * `aria-label` do SVG e usa só o texto do botão. Aqui o gráfico vira
   * decoração (aria-hidden) e o resumo textual fica no botão.
   */
  decorativo?: boolean;
};

export function GraficoLinha({ series, refMin, refMax, altura = 132, corEixo = "var(--bpp-grafico-eixo, rgba(10,31,68,0.72))", ariaLabel, decorativo = false }: Props & { ariaLabel: string }) {
  const W = 320;
  const H = altura;
  const padX = 8;
  const padTop = 12;
  const padBottom = 24;

  const valores = series.flatMap((s) => s.pontos.map((p) => p.valor)).filter((v): v is number => v !== null);
  const refs = [refMin, refMax].filter((v): v is number => typeof v === "number");
  const limitesFaixas = series.flatMap((s) => (s.faixa ? [s.faixa.min, s.faixa.max] : []));
  let min = Math.min(...valores, ...refs, ...limitesFaixas);
  let max = Math.max(...valores, ...refs, ...limitesFaixas);
  // M-33: sem valores o componente devolvia `null` e sobrava um espaço vazio
  // sem explicação. Agora diz por que o gráfico não aparece.
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return (
      <p className="rounded-xl border border-dashed border-current/20 px-3 py-4 text-center text-xs opacity-70">
        Ainda não há dados suficientes para este gráfico.
      </p>
    );
  }
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const margem = (max - min) * 0.12;
  min -= margem;
  max += margem;

  const totalPontos = Math.max(...series.map((s) => s.pontos.length), 2);
  const x = (i: number) => padX + (i * (W - padX * 2)) / (totalPontos - 1);
  const y = (v: number) => padTop + ((max - v) * (H - padTop - padBottom)) / (max - min);

  // Ponto nulo quebra o traço: o próximo ponto real recomeça com "M", na
  // posição do seu próprio índice (as séries continuam alinhadas no tempo).
  const caminho = (pontos: PontoSerie[]) => {
    let d = "";
    let inicio = true;
    pontos.forEach((p, i) => {
      if (p.valor === null) {
        inicio = true;
        return;
      }
      d += `${inicio ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.valor).toFixed(1)} `;
      inicio = false;
    });
    return d.trim();
  };

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto min-h-[120px] max-h-48"
      role={decorativo ? undefined : "img"}
      aria-label={decorativo ? undefined : ariaLabel}
      aria-hidden={decorativo ? true : undefined}
      preserveAspectRatio="xMidYMid meet"
    >
      {typeof refMin === "number" && typeof refMax === "number" && (
        <rect
          x={padX}
          y={y(refMax)}
          width={W - padX * 2}
          height={Math.max(2, y(refMin) - y(refMax))}
          fill="rgba(18,123,76,0.10)"
        />
      )}
      {/* Faixa por série: cada linha tem a própria referência (ver SerieGrafico.faixa). */}
      {series.map((s, i) =>
        s.faixa ? (
          <rect
            key={`faixa-${i}`}
            x={padX}
            y={y(s.faixa.max)}
            width={W - padX * 2}
            height={Math.max(2, y(s.faixa.min) - y(s.faixa.max))}
            style={{ fill: s.cor }}
            opacity={0.08}
          />
        ) : null,
      )}
      {[0.25, 0.5, 0.75].map((f) => (
        <line
          key={f}
          x1={padX}
          x2={W - padX}
          y1={padTop + f * (H - padTop - padBottom)}
          y2={padTop + f * (H - padTop - padBottom)}
          style={{ stroke: corEixo }}
          strokeWidth="0.8"
          strokeDasharray="3 4"
        />
      ))}

      {series.map((s, idx) => (
        <g key={idx}>
          {s.area && s.pontos.length > 1 && !s.pontos.some((p) => p.valor === null) && (
            <path
              d={`${caminho(s.pontos)} L ${x(s.pontos.length - 1)} ${H - padBottom} L ${x(0)} ${H - padBottom} Z`}
              /* FASE 3: cor via style (aceita var(--bion-*)); atributos de
                 apresentação SVG não resolvem custom properties. */
              style={{ fill: s.cor }}
              opacity={0.12}
            />
          )}
          <path d={caminho(s.pontos)} fill="none" style={{ stroke: s.cor }} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          {s.pontos.map((p, i) =>
            p.valor === null ? null : (
              <circle key={i} cx={x(i)} cy={y(p.valor)} r="3" style={{ fill: s.cor }} stroke="rgba(255,255,255,0.85)" strokeWidth="1" />
            ),
          )}
        </g>
      ))}

      {(series[0]?.pontos.length ?? 0) > 1 && (
        <>
          <text x={padX} y={H - 6} fontSize="14" style={{ fill: corEixo }}>
            {series[0].pontos[0].rotulo}
          </text>
          <text x={W - padX} y={H - 6} fontSize="14" style={{ fill: corEixo }} textAnchor="end">
            {series[0].pontos[series[0].pontos.length - 1].rotulo}
          </text>
        </>
      )}
    </svg>
  );
}
