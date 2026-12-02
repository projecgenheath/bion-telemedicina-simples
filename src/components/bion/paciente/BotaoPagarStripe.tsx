"use client";

import { useEffect, useState } from "react";
import { CreditCard, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { abrirCheckoutStripe, situacaoCheckoutStripe, type AlvoCheckout, type SituacaoCheckout } from "./pagamento-stripe-cliente";

/** Aviso único: o cartão deste ambiente não cobra. Não substitui o botão quando o Stripe está ligado. */
export function AvisoCartaoIndisponivel({ className = "" }: { className?: string }) {
  return (
    <p role="note" className={`text-sm leading-relaxed text-amber-950 dark:text-amber-100 ${className}`}>
      O cartão não está disponível neste ambiente de teste. Nenhum valor é cobrado.
    </p>
  );
}

/**
 * Botão "Pagar" (cartão, checkout Stripe). Só aparece com a flag ligada.
 * Paga a consulta (consultaId), a renovação de receita ou a diferença da
 * espera do médico (pagamentoId), ou a multa da remarcação (remarcacaoId).
 */
export function BotaoPagarStripe({
  consultaId,
  pagamentoId,
  remarcacaoId,
  rotulo = "Pagar",
  className = "",
}: {
  consultaId?: string;
  pagamentoId?: string;
  remarcacaoId?: string;
  rotulo?: string;
  className?: string;
}) {
  const [situacao, setSituacao] = useState<SituacaoCheckout | "carregando">("carregando");
  const [abrindo, setAbrindo] = useState(false);
  const [verificando, setVerificando] = useState(false);
  useEffect(() => {
    let vivo = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const aplicar = (s: SituacaoCheckout) => {
      if (!vivo) return;
      setSituacao(s);
      if (s === "incerto") {
        // Falha de rede não cacheia: tenta de novo uma vez antes de desistir.
        timer = setTimeout(() => {
          situacaoCheckoutStripe().then((b) => vivo && setSituacao(b));
        }, 4000);
      }
    };
    situacaoCheckoutStripe().then(aplicar);
    return () => {
      vivo = false;
      if (timer) clearTimeout(timer);
    };
  }, []);
  const alvo: AlvoCheckout | null = remarcacaoId
    ? { remarcacaoId }
    : pagamentoId
      ? { pagamentoId }
      : consultaId
        ? { consultaId }
        : null;
  if (!alvo || situacao === "carregando") return null;
  if (situacao === "desligado") return <AvisoCartaoIndisponivel className="mt-2" />;

  const pagar = async () => {
    // B-04: estado "incerto" (GET da flag falhou) não esconde mais o botão.
    // Refaz a checagem no clique: se o cartão estiver desligado, aparece o
    // aviso; se estiver ligado, segue para o checkout; se continuar sem
    // resposta, o paciente vê o erro e pode tentar de novo.
    if (situacao === "incerto") {
      setVerificando(true);
      const s = await situacaoCheckoutStripe();
      setVerificando(false);
      setSituacao(s);
      if (s !== "ligado") {
        if (s === "incerto") toast.error("Não consegui falar com o servidor. Tente de novo em instantes.");
        return;
      }
    }
    setAbrindo(true);
    const r = await abrirCheckoutStripe(alvo);
    if (r.url) {
      window.location.assign(r.url);
      return;
    }
    toast.error(r.erro ?? "Não foi possível abrir o pagamento.");
    setAbrindo(false);
  };

  if (situacao === "incerto") {
    return (
      <div className={`mt-2 ${className}`}>
        <p role="status" className="text-sm leading-relaxed text-amber-950 dark:text-amber-100">
          Não consegui confirmar a forma de pagamento agora.
        </p>
        <button
          type="button"
          onClick={() => void pagar()}
          disabled={verificando || abrindo}
          className="bp-acao bion-toque mt-2 inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm disabled:opacity-60"
        >
          <RotateCw className="w-4 h-4" aria-hidden /> {verificando || abrindo ? "Verificando…" : "Tentar de novo"}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={pagar}
      disabled={abrindo}
      className={`bp-acao bion-toque inline-flex items-center justify-center gap-2 min-h-11 px-4 text-sm disabled:opacity-60 ${className}`}
    >
      <CreditCard className="w-4 h-4" aria-hidden /> {abrindo ? "Abrindo pagamento…" : rotulo}
    </button>
  );
}