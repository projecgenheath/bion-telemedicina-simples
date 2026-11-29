"use client";

import { FileText } from "lucide-react";
import type { AnamneseResumo, Consulta } from "@/lib/bion-store";
import { ROTULOS_ANAMNESE } from "@/components/bion/consulta/rotulos-anamnese";
import { ehCampoInternoColeta, rotuloCampoColeta, textoValorColeta } from "./triagem-valor";

/** Uma anamnese (BION IA) — mesma leitura de `coleta` do PainelLateral. */
export function BlocoAnamnese({ a, consulta }: { a: AnamneseResumo; consulta?: Consulta }) {
  const etapas = Object.entries(a.coleta);
  return (
    <article className="bp-glass bm-animar p-4 space-y-3" aria-label="Anamnese da BION IA">
      <header className="flex flex-col items-start gap-1.5">
        <div>
          {/* L-04: o bloco não tinha título de verdade e as etapas iam de
              h4 sem h3 acima. */}
          <h2 className="text-sm font-black">Anamnese · BION IA</h2>
          <div className="text-xs text-bion-ink/75 dark:text-bion-paper/75">
            {consulta ? `Consulta de ${consulta.data} às ${consulta.hora}` : "Consulta"} · atualizada {a.atualizadaEm.toLowerCase()}
          </div>
        </div>
        <span
          className={`text-[11px] font-bold px-2 py-1 rounded-full ${
            a.status === "concluida"
              ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
              : "bg-amber-500/15 text-amber-800 dark:text-amber-200"
          }`}
        >
          {a.status === "concluida" ? "Concluída" : `Em andamento · ${ROTULOS_ANAMNESE[a.etapa] ?? a.etapa}`}
        </span>
      </header>

      {a.documentos.map((d, i) => (
        <div key={`${d.nome}-${i}`} className="flex items-center gap-2 text-sm">
          <FileText className="w-4 h-4 shrink-0" aria-hidden />
          <span className="min-w-0">
            <span className="font-bold">{d.nome}</span>
            <span className="block text-xs text-bion-ink/75 dark:text-bion-paper/75">
              {d.exameImportado ? `Laudo importado${d.resumo ? ` — ${d.resumo}` : ""}` : "Documento anexado na anamnese"}
            </span>
          </span>
        </div>
      ))}

      {etapas.length === 0 ? (
        <p className="text-sm text-bion-ink/75 dark:text-bion-paper/75">
          Ainda sem dados coletados — aparecem aqui conforme o paciente conversa com a BION IA.
        </p>
      ) : (
        etapas.map(([etapa, campos]) => {
          // Campos internos do motor (_n) fora; valores formatados como
          // texto corrido (a coleta do LLM pode trazer objetos/listas —
          // antes saíam em JSON cru na tela do médico).
          const linhas = Object.entries(campos)
            .filter(([campo]) => !ehCampoInternoColeta(campo))
            .map(([campo, v]) => ({ campo, texto: textoValorColeta(v) }))
            .filter((l) => l.texto !== "");
          if (!linhas.length) return null;
          return (
            <section key={etapa}>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75">
                {ROTULOS_ANAMNESE[etapa] ?? etapa}
              </h3>
              <dl className="mt-1 space-y-0.5 text-sm">
                {linhas.map(({ campo, texto }) => (
                  <div key={campo}>
                    <dt className="inline text-bion-ink/75 dark:text-bion-paper/75">{rotuloCampoColeta(campo)}: </dt>
                    <dd className="inline">{texto}</dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })
      )}
    </article>
  );
}

/** Triagem: anamneses das consultas DESTE paciente comigo (mais recente primeiro). */
export function TriagemPaciente({ anamneses, consultas }: { anamneses: AnamneseResumo[]; consultas: Consulta[] }) {
  const porId = new Map(consultas.map((c) => [c.id, c]));
  const minhas = anamneses.filter((a) => porId.has(a.consultaId)).sort((a, b) => b.ts - a.ts);
  if (!minhas.length) {
    return (
      <div className="p-5">
        <div className="bp-glass p-5 text-sm text-bion-ink/75 dark:text-bion-paper/75">
          Este paciente ainda não iniciou a triagem com a BION IA para as consultas com você.
        </div>
      </div>
    );
  }
  return (
    <div className="p-5 space-y-3">
      {minhas.map((a) => (
        <BlocoAnamnese key={a.id} a={a} consulta={porId.get(a.consultaId)} />
      ))}
    </div>
  );
}
