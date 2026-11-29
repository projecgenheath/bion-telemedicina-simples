"use client";

/**
 * Campo de CID-10 com busca no catálogo local (item 32 da auditoria de
 * melhorias médicas). Mesmo comportamento do CampoMedicamentoBusca:
 * digita código ("J30") ou termo ("sinusite"), a lista sugere entradas
 * do catálogo e selecionar preenche o campo.
 *
 * CONTRATO (não muda): o valor continua sendo SÓ o código CID, no
 * formato que a API já aceita — selecionar grava o código e a descrição
 * aparece como legenda de conferência logo abaixo ("J30.1 — Rinite
 * alérgica devida a pólen"). Digitação livre continua possível para
 * códigos fora do subconjunto curado (a tabela completa é bem maior).
 */
import { useId, useMemo, useState } from "react";
import { buscarCid, cidDoCatalogo } from "@/lib/cid10";

export function CampoCidBusca({
  valor,
  onChange,
  className,
  placeholder,
  ariaLabel,
  maxLength,
  readOnly,
}: {
  valor: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  maxLength?: number;
  readOnly?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  // M-11: a lista só abria ao mouse. Setas + Enter navegam e escolhem.
  const [ativo, setAtivo] = useState(-1);
  const listaId = useId();
  const sugestoes = useMemo(() => (readOnly ? [] : buscarCid(valor)), [valor, readOnly]);
  const entradaAtual = useMemo(() => cidDoCatalogo(valor), [valor]);
  const mostrar = aberto && sugestoes.length > 0;
  const escolher = (i: number) => {
    const s = sugestoes[i];
    if (!s) return;
    onChange(s.codigo);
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
        readOnly={readOnly}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={mostrar}
        aria-controls={listaId}
        aria-autocomplete="list"
        aria-activedescendant={mostrar && ativo >= 0 ? `${listaId}-${ativo}` : undefined}
        autoComplete="off"
        className={className}
      />
      {/* Legenda de conferência: o que o código escolhido significa. Não
          faz parte do valor gravado (que continua sendo só o código). */}
      {entradaAtual && (
        <p className="mt-1 text-[11px] leading-snug opacity-70">
          {entradaAtual.codigo} — {entradaAtual.descricao}
        </p>
      )}
      {mostrar && (
        <ul
          id={listaId}
          role="listbox"
          aria-label="Sugestões de CID"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-2xl border border-bion-ink/15 bg-white py-1 shadow-xl dark:bg-zinc-900"
        >
          {sugestoes.map((s, i) => (
            <li
              key={s.codigo}
              id={`${listaId}-${i}`}
              role="option"
              aria-selected={ativo === i}
              className={ativo === i ? "bg-bion-lavender/60" : undefined}
            >
              <button
                type="button"
                tabIndex={-1}
                className="block w-full px-3 py-2 text-left text-sm hover:bg-bion-lavender/60"
                // onMouseDown (antes do blur do input) para o clique valer.
                onMouseDown={(e) => {
                  e.preventDefault();
                  escolher(i);
                }}
              >
                <span className="font-bold">{s.codigo}</span>
                <span className="opacity-80"> — {s.descricao}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
