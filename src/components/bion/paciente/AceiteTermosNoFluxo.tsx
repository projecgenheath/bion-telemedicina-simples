"use client";

import { useCallback, useEffect, useId, useState } from "react";
import {
  TEXTO_ACEITE_TERMOS,
  URL_POLITICA_PRIVACIDADE,
  URL_TERMOS_PACIENTE,
  aceiteTermosPayload,
  limparRecusaTermos,
} from "@/lib/aceite-termos";

/**
 * Aceite dos termos atualizados DENTRO do fluxo (agendamento, renovação,
 * retorno e pagamento), sem sair da tela e sem perder o que já foi escolhido.
 *
 * Por quê: o paciente pode tocar em "Agora não" no portão de termos
 * (GuardaAceiteTermos, modo limitado). Aí o servidor recusa agendar/renovar/
 * pagar com 403 ACEITE_TERMOS_PENDENTE ("Para pedir uma nova consulta ou
 * renovação, aceite os termos atualizados."), e antes a tela só mostrava esse
 * texto, sem nenhum jeito de aceitar.
 *
 * A caixa usa a MESMA API do portão: GET/POST /api/paciente/aceite-termos.
 * Não altera nenhum texto jurídico: só aponta para /termos-de-uso e
 * /politica-de-privacidade, em nova aba (a tela de trás fica como está).
 */

export const ROTA_ACEITE_PACIENTE = "/api/paciente/aceite-termos";


/** true = falta aceite; false = em dia; null = não deu para conferir. */
export async function consultarAceitePendentePaciente(): Promise<boolean | null> {
  try {
    const r = await fetch(ROTA_ACEITE_PACIENTE, { cache: "no-store", credentials: "same-origin" });
    const j = (await r.json().catch(() => null)) as { pendente?: unknown } | null;
    if (!r.ok || !j || typeof j.pendente !== "boolean") return null;
    return j.pendente;
  } catch {
    return null;
  }
}

export type EstadoAceiteFluxo = {
  /** Mostrar a caixa de aceite nesta tela. */
  pedirAceite: boolean;
  /** Aceite registrado agora há pouco (mostra a confirmação). */
  aceitoAgora: boolean;
  /** Chamar quando o servidor recusar por falta de aceite (403 ACEITE_TERMOS_PENDENTE). */
  marcarPendente: () => void;
  /** Chamar depois que o aceite foi registrado pela caixa. */
  aoAceitar: () => void;
};

/**
 * Estado do aceite no fluxo. Com `ativo`, confere antes (proativo) pela API;
 * se a conferência falhar, não bloqueia nada — a recusa do servidor ainda
 * liga a caixa (reativo).
 */
export function useAceiteTermosNoFluxo(ativo = true): EstadoAceiteFluxo {
  const [pedirAceite, setPedirAceite] = useState(false);
  const [aceitoAgora, setAceitoAgora] = useState(false);

  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    void consultarAceitePendentePaciente().then((p) => {
      if (vivo && p === true) setPedirAceite(true);
    });
    return () => {
      vivo = false;
    };
  }, [ativo]);

  const marcarPendente = useCallback(() => {
    setAceitoAgora(false);
    setPedirAceite(true);
  }, []);
  const aoAceitar = useCallback(() => {
    setPedirAceite(false);
    setAceitoAgora(true);
  }, []);

  return { pedirAceite, aceitoAgora, marcarPendente, aoAceitar };
}

export const TEXTO_ACEITE_REGISTRADO = "Aceite registrado. Agora você pode continuar.";

/** Confirmação curta depois do aceite (some quando a tela decide). */
export function AvisoAceiteRegistrado({ className = "" }: { className?: string }) {
  return (
    <p
      role="status"
      className={`rounded-xl border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-[13px] font-semibold text-emerald-800 dark:text-emerald-200 ${className}`}
    >
      {TEXTO_ACEITE_REGISTRADO}
    </p>
  );
}

/**
 * Caixa de aceite: links dos textos (nova aba), caixa de marcar e botão
 * "Aceitar e continuar". Registra pela API real e chama `onAceito`.
 */
export function CaixaAceiteTermosNoFluxo({
  onAceito,
  className = "",
}: {
  onAceito: () => void;
  className?: string;
}) {
  const id = useId();
  const [marcado, setMarcado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function aceitar() {
    if (!marcado || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await fetch(ROTA_ACEITE_PACIENTE, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(aceiteTermosPayload("PACIENTE")),
      });
      const j = (await r.json().catch(() => null)) as { pendente?: boolean; erro?: string } | null;
      if (!r.ok) {
        setErro(j?.erro ?? "Não foi possível registrar o aceite. Tente novamente.");
        return;
      }
      if (j?.pendente) {
        setErro("O aceite não foi registrado. Tente novamente.");
        return;
      }
      limparRecusaTermos();
      onAceito();
    } catch {
      setErro("Falha de conexão com o servidor. Tente novamente.");
    } finally {
      setEnviando(false);
    }
  }

  const link = "font-semibold text-primary underline underline-offset-2";
  return (
    <div
      role="group"
      aria-labelledby={`${id}-titulo`}
      data-aceite-termos-fluxo
      className={`space-y-3 rounded-2xl border border-amber-500/40 bg-amber-50 p-4 text-left text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-50 ${className}`}
    >
      <p id={`${id}-titulo`} className="text-sm font-bold">
        Termos de Uso e Política de Privacidade atualizados
      </p>
      <p className="text-[13px] leading-relaxed">
        Para continuar, leia e aceite a versão atual. O que você já escolheu nesta tela continua aqui.
      </p>
      <div className="flex items-start gap-3">
        <input
          id={`${id}-caixa`}
          type="checkbox"
          checked={marcado}
          disabled={enviando}
          onChange={(e) => setMarcado(e.target.checked)}
          aria-label={TEXTO_ACEITE_TERMOS}
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-input accent-primary"
        />
        <label htmlFor={`${id}-caixa`} className="text-[13px] leading-relaxed">
          Li e aceito os{" "}
          <a href={URL_TERMOS_PACIENTE} target="_blank" rel="noopener noreferrer" className={link}>
            Termos de Uso
          </a>{" "}
          e a{" "}
          <a href={URL_POLITICA_PRIVACIDADE} target="_blank" rel="noopener noreferrer" className={link}>
            Política de Privacidade
          </a>
        </label>
      </div>
      {erro ? (
        <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300">
          {erro}
        </p>
      ) : null}
      <button
        type="button"
        onClick={() => void aceitar()}
        disabled={!marcado || enviando}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        {enviando ? "Registrando…" : "Aceitar e continuar"}
      </button>
    </div>
  );
}
