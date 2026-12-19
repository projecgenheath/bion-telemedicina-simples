"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { abrirCheckoutStripe, type AlvoCheckout, type ResumoCobranca } from "./pagamento-stripe-cliente";
import { dispararMeta } from "@/lib/aquisicao/meta-cliente";
import { CaixaAceiteTermosNoFluxo } from "./AceiteTermosNoFluxo";
import { ehRecusaAceiteTermos } from "@/lib/aceite-termos";

type CheckoutEmbutido = { destroy: () => void; mount: (alvo: HTMLElement) => void };

type StripeJs = (chave: string, opcoes?: { stripeAccount?: string }) => {
  initEmbeddedCheckout: (o: { clientSecret: string; onComplete?: () => void }) => Promise<CheckoutEmbutido>;
};

declare global {
  interface Window {
    Stripe?: StripeJs;
  }
}

const SCRIPT = "https://js.stripe.com/v3/";
let carga: Promise<void> | null = null;

function carregarStripeJs(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("sem janela"));
  if (window.Stripe) return Promise.resolve();
  if (!carga) {
    carga = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SCRIPT;
      s.async = true;
      s.onload = () => (window.Stripe ? resolve() : reject(new Error("sem Stripe")));
      s.onerror = () => {
        carga = null;
        reject(new Error("script"));
      };
      document.head.appendChild(s);
    });
  }
  return carga;
}

/**
 * Cartão na própria tela da BION. O número vai direto para o Stripe, no
 * quadro deles. Esta tela não guarda o cartão e não abre outra página.
 */
export function PagamentoNoApp({
  alvo,
  consultaIdVolta,
  tipoVolta,
  onConcluido,
  onResumo,
}: {
  alvo: AlvoCheckout;
  consultaIdVolta?: string | null;
  tipoVolta?: string | null;
  onConcluido?: () => void;
  /** Resumo do servidor (título, valor, horário, prazo da reserva). */
  onResumo?: (r: ResumoCobranca) => void;
}) {
  const router = useRouter();
  const caixa = useRef<HTMLDivElement>(null);
  const iniciado = useRef<string | null>(null);
  const aoConcluir = useRef(onConcluido);
  const aoResumo = useRef(onResumo);
  // Ref atualizada fora do render (regra react-hooks/refs).
  useEffect(() => {
    aoConcluir.current = onConcluido;
    aoResumo.current = onResumo;
  }, [onConcluido, onResumo]);
  const chaveAlvo = JSON.stringify(alvo);
  const [estado, setEstado] = useState<{ alvo: string; erro: string | null; abrindo: boolean; termos?: boolean }>({
    alvo: chaveAlvo,
    erro: null,
    abrindo: true,
  });
  // Muda depois do aceite dos termos: reabre o checkout da MESMA cobrança.
  const [tentativa, setTentativa] = useState(0);
  // Quando o alvo muda, o estado "reinicia" na leitura — sem setState no efeito.
  const atual = estado.alvo === chaveAlvo ? estado : { alvo: chaveAlvo, erro: null, abrindo: true };
  const erro = atual.erro;
  const abrindo = atual.abrindo;

  useEffect(() => {
    let vivo = true;
    let checkout: CheckoutEmbutido | null = null;
    const alvoAtual = JSON.parse(chaveAlvo) as AlvoCheckout;
    void (async () => {
      const r = await abrirCheckoutStripe(alvoAtual);
      if (!vivo) return;
      if (r.resumo) aoResumo.current?.(r.resumo);
      // InitiateCheckout sem dado de saúde: valor e um rótulo genérico.
      if (r.clientSecret && iniciado.current !== chaveAlvo) {
        iniciado.current = chaveAlvo;
        dispararMeta("InitiateCheckout", {
          value: r.resumo ? r.resumo.valorCentavos / 100 : undefined,
          currency: "BRL",
          content_name: "consultaId" in alvoAtual ? "Consulta BION" : "Pagamento BION",
        });
      }
      if (!r.clientSecret || !r.chavePublica) {
        setEstado({
          alvo: chaveAlvo,
          erro: r.erro ?? "Não foi possível abrir o pagamento. Nada foi cobrado.",
          abrindo: false,
          termos: ehRecusaAceiteTermos(r),
        });
        return;
      }
      try {
        await carregarStripeJs();
        if (!vivo || !window.Stripe || !caixa.current) return;
        const stripe = window.Stripe(r.chavePublica, r.conta ? { stripeAccount: r.conta } : undefined);
        const criado = await stripe.initEmbeddedCheckout({
          clientSecret: r.clientSecret,
          onComplete: () => {
            if (!vivo) return;
            if (aoConcluir.current) {
              aoConcluir.current();
              return;
            }
            const q = consultaIdVolta
              ? `consulta=${encodeURIComponent(consultaIdVolta)}`
              : `tipo=${encodeURIComponent(tipoVolta || "consulta")}`;
            router.push(`/pagamento/sucesso?${q}`);
          },
        });
        if (!vivo) {
          criado.destroy();
          return;
        }
        checkout = criado;
        criado.mount(caixa.current);
        setEstado({ alvo: chaveAlvo, erro: null, abrindo: false });
      } catch {
        if (vivo) {
          setEstado({ alvo: chaveAlvo, erro: "Não foi possível abrir o pagamento aqui. Nada foi cobrado.", abrindo: false });
        }
      }
    })();
    return () => {
      vivo = false;
      checkout?.destroy();
    };
  }, [chaveAlvo, consultaIdVolta, tipoVolta, router, tentativa]);

  return (
    <div className="space-y-2">
      {abrindo && !erro ? <p className="text-sm bpp-sheet-suave">Abrindo o pagamento seguro…</p> : null}
      {erro && atual.termos ? (
        // Falta o aceite dos termos vigentes: oferece o aceite aqui mesmo e,
        // depois de registrado, reabre o pagamento desta cobrança.
        <CaixaAceiteTermosNoFluxo
          onAceito={() => {
            setEstado({ alvo: chaveAlvo, erro: null, abrindo: true });
            setTentativa((t) => t + 1);
          }}
        />
      ) : erro ? (
        <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">
          {erro}
        </p>
      ) : null}
      {/* Fundo branco: o formulário do Stripe é claro e fica nítido como um
          terminal de pagamento, sem “buraco” transparente enquanto carrega. */}
      <div
        ref={caixa}
        aria-label="Pagamento com cartão"
        className={`w-full overflow-hidden rounded-2xl bg-white ring-1 ring-black/10 ${erro ? "hidden" : "min-h-[360px]"}`}
      />
    </div>
  );
}
