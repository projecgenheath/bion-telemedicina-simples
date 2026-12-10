"use client";

import type { Msg } from "./chat-bion-types";
import { BlocoRaciocinio } from "../BlocoRaciocinio";

/**
 * M-16: negrito do chat sem o `split("**")` cru. Com número ímpar de
 * marcadores, o resto da resposta virava negrito; agora o `**` que ficou
 * aberto aparece como texto, como a pessoa escreveu.
 */
export function TextoComNegrito({ texto }: { texto: string }) {
  const partes = texto.split("**");
  // Marcador aberto sobrando: a última parte era um `**` sem par.
  const sobrouMarcador = partes.length % 2 === 0;
  return (
    <>
      {partes.map((parte, j) => {
        if (j === 0) return <span key={j}>{parte}</span>;
        const negrito = j % 2 === 1 && !(sobrouMarcador && j === partes.length - 1);
        if (negrito) return <strong key={j}>{parte}</strong>;
        // Parte normal entre negritos: o marcador já foi consumido pelo
        // split e NÃO volta como texto (antes todo trecho após o primeiro
        // negrito ganhava um `**` literal na frente). Só o marcador aberto
        // sem par (última parte ímpar) aparece literal.
        const abertoSemPar = sobrouMarcador && j === partes.length - 1;
        return <span key={j}>{abertoSemPar ? `**${parte}` : parte}</span>;
      })}
    </>
  );
}

export function ChatListaMensagens({
  mensagens,
  pensando,
  segundosEspera = 0,
}: {
  mensagens: Msg[];
  pensando: boolean;
  segundosEspera?: number;
}) {
  return (
    <>
      {mensagens.map((m, i) => (
        <div key={i} className={`flex ${m.remetente === "usuario" ? "justify-end" : "justify-start"}`}>
          <div
            // M-14: falha da IA é anunciada como alerta; antes só a borda âmbar
            // dizia que era erro e o leitor de tela lia como resposta normal.
            role={m.tipo === "erro" ? "alert" : undefined}
            className={`max-w-[85%] px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
              m.remetente === "usuario"
                ? "bp-acao rounded-3xl rounded-br-md"
                : `bp-glass rounded-3xl rounded-bl-md text-bion-ink dark:text-bion-paper ${m.tipo === "erro" ? "border-2 border-amber-500/60" : ""} ${m.tipo?.startsWith("sucesso") ? "border-2 border-emerald-500/60" : ""} ${m.tipo === "anamnese" ? "border-l-4 border-l-bion-sea dark:border-l-[#9DBCF7]" : ""}`
            }`}
          >
            <TextoComNegrito texto={m.texto} />
            {m.remetente === "ia" && <BlocoRaciocinio raciocinio={m.raciocinio} />}
            {m.remetente === "ia" && m.fonte === "gemini" && (
              <div className="text-xs mt-2 opacity-70" aria-hidden="true">
                {/gemma/i.test(m.modelo ?? "") ? "Gemma 4 26B" : "Gemini"}
              </div>
            )}
          </div>
        </div>
      ))}

      {pensando && (
        <div className="flex justify-start">
          {/* M-15: o contador muda a cada segundo; com aria-live nele o leitor
              de tela repetia "Pensando… 5s, 6s…". Só o texto fixo é anunciado. */}
          <div className="bp-glass bpp-animar px-4 py-3 rounded-3xl rounded-bl-md" role="status">
            <div className="flex items-center gap-3">
              <div className="flex gap-1.5" aria-hidden="true">
                {[0, 1, 2].map((d) => (
                  <span
                    key={d}
                    className="w-2 h-2 rounded-full bg-bion-ink/40 dark:bg-white/40 motion-safe:animate-bounce"
                    style={{ animationDelay: `${d * 0.15}s` }}
                  />
                ))}
              </div>
              <span className="text-xs opacity-80" aria-hidden="true">
                {segundosEspera > 2 ? `Pensando… ${segundosEspera}s` : "Digitando…"}
              </span>
              <span className="sr-only">BION está digitando</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}