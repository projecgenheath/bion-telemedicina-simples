"use client";

import type { KeyboardEvent } from "react";
import { Moon, Sun } from "lucide-react";
import { useDensidadeAdmin, useTemaAdmin } from "./preferencias";
import "../admin.css";

/**
 * Teclado do radiogroup: setas andam entre as opções (com volta), Home/End vão
 * aos extremos e a opção escolhida recebe o foco. Sem isso o role="radio"
 * promete uma navegação que os botões não fazem.
 */
function aoSetaRadio<T extends string>(
  e: KeyboardEvent<HTMLButtonElement>,
  valores: readonly T[],
  atual: T,
  definir: (v: T) => void,
) {
  const i = valores.indexOf(atual);
  let alvo = -1;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") alvo = (i + 1) % valores.length;
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") alvo = (i - 1 + valores.length) % valores.length;
  else if (e.key === "Home") alvo = 0;
  else if (e.key === "End") alvo = valores.length - 1;
  if (alvo < 0) return;
  e.preventDefault();
  definir(valores[alvo]);
  const botoes = Array.from(
    e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [],
  );
  botoes[alvo]?.focus();
}

/** Seletor Clean / Dark (mesmo vocabulário e mesma chave "bion-tema" do app). */
export function AlternarTema() {
  const { tema, definir } = useTemaAdmin();
  const opcoes = [
    { v: "claro" as const, r: "Clean", I: Sun },
    { v: "escuro" as const, r: "Dark", I: Moon },
  ];
  return (
    <div role="radiogroup" aria-label="Tema" className="inline-flex rounded-full p-1 ba-botao-secundario">
      {opcoes.map(({ v, r, I }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={tema === v}
          tabIndex={tema === v ? 0 : -1}
          onKeyDown={(e) => aoSetaRadio(e, opcoes.map((o) => o.v), tema, definir)}
          onClick={() => definir(v)}
          className={`ba-botao !min-h-9 !px-4 ${tema === v ? "ba-botao-primario" : ""}`}
        >
          <I className="w-4 h-4" aria-hidden /> {r}
        </button>
      ))}
    </div>
  );
}

/** Densidade dos dados do admin: Compacta (padrão no desktop) ou Confortável. */
export function AlternarDensidade() {
  const { densidade, definir } = useDensidadeAdmin();
  const opcoes = [
    { v: "compacta" as const, r: "Compacta" },
    { v: "confortavel" as const, r: "Confortável" },
  ];
  return (
    <div role="radiogroup" aria-label="Densidade dos dados" className="inline-flex rounded-full p-1 ba-botao-secundario">
      {opcoes.map(({ v, r }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={densidade === v}
          tabIndex={densidade === v ? 0 : -1}
          onKeyDown={(e) => aoSetaRadio(e, opcoes.map((o) => o.v), densidade, definir)}
          onClick={() => definir(v)}
          className={`ba-botao !min-h-9 !px-4 ${densidade === v ? "ba-botao-primario" : ""}`}
        >
          {r}
        </button>
      ))}
    </div>
  );
}
