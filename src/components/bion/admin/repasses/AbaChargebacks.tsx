"use client";

import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { EstadoErro, EstadoVazio, Esqueleto } from "../ui/Estados";
import { brl } from "../tempo";
import { chamarApi, useRecurso } from "./recurso";

const MOTIVO_MIN = 10;

/** Status e motivo do Stripe em português: "lost"/"won" decidem cobrança e crédito. */
const ROTULO_STRIPE: Record<string, string> = {
  lost: "disputa perdida",
  won: "disputa ganha",
  needs_response: "precisa de resposta",
  under_review: "em análise",
  warning_needs_response: "aviso: precisa de resposta",
  warning_under_review: "aviso: em análise",
  warning_closed: "aviso encerrado",
  charge_refunded: "cobrança estornada",
};
const ROTULO_MOTIVO_STRIPE: Record<string, string> = {
  fraudulent: "fraude",
  duplicate: "cobrança duplicada",
  product_not_received: "produto não recebido",
  product_unacceptable: "produto não aceito",
  unrecognized: "não reconhecida pelo portador",
  credit_not_processed: "crédito não processado",
  subscription_canceled: "assinatura cancelada",
  general: "geral",
};
const rotuloStripe = (s: string) => ROTULO_STRIPE[s] ?? s;
const rotuloMotivoStripe = (s: string) => ROTULO_MOTIVO_STRIPE[s] ?? s;

export type ChargebackLista = {
  id: string;
  stripeDisputeId: string;
  consultaId: string | null;
  medico: string | null;
  valorCentavos: number;
  semMedico: boolean;
  creditoPendente: boolean;
  creditoDevolvidoEm: string | null;
  creditoDevolvidoMotivo: string | null;
  taxaDisputaCentavos: number | null;
  descontoCentavos: number;
  statusStripe: string;
  motivoStripe: string | null;
  falhaBion: boolean;
  falhaBionMotivo: string | null;
  falhaBionPor: string | null;
  falhaBionEm: string | null;
  liquidado: boolean;
  transferenciaFalhaBion: {
    /** Só há transferência quando a cobrança é direta e a disputa já foi perdida. */
    possivel: boolean;
    valorCentavos: number;
    status: string | null;
    enviadoEm: string | null;
  };
  taxasPlataforma: {
    status: string | null;
    valorCentavos: number | null;
    reversaoCentavos: number;
    descontadoCentavos: number;
    erro: string | null;
  } | null;
  criadoEm: string;
};

/**
 * Chargebacks (modo plataforma): o médico arca com a taxa do cartão e a
 * dispute fee, salvo "falha da BION" (cláusula 10.13). Marcar exige motivo
 * e fica na auditoria; não dá para mudar depois que o desconto entrou num repasse.
 */
export function AbaChargebacks() {
  const r = useRecurso<{ chargebacks: ChargebackLista[]; total?: number }>("/api/admin/chargebacks");
  if (!r.dados && r.carregando) return <Esqueleto variante="cards" quantidade={2} rotulo="Carregando chargebacks…" />;
  if (!r.dados) return <EstadoErro mensagem={r.erro} onTentar={r.recarregar} />;
  const lista = r.dados.chargebacks;
  if (lista.length === 0) return <EstadoVazio icone={ShieldAlert} tom="ok" titulo="Nenhum chargeback" texto="As disputas abertas no Stripe aparecem aqui." />;
  const total = r.dados.total ?? lista.length;
  return (
    <div className="space-y-3">
      {lista.length < total ? (
        // Histórico sem poda: a rota devolve os 200 mais recentes.
        <p className="ba-aviso" data-tom="atencao" role="status">
          Mostrando os {lista.length} chargebacks mais recentes de {total}. Para ver os antigos, filtre por período no Stripe.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {lista.map((c) => (
          <CardChargeback key={c.id} c={c} onMudou={r.recarregar} />
        ))}
      </div>
    </div>
  );
}

function CardChargeback({ c, onMudou }: { c: ChargebackLista; onMudou: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const marcar = !c.falhaBion;
  const credito = c.creditoPendente;
  const tp = c.taxasPlataforma;
  const recuperado = tp ? tp.reversaoCentavos + tp.descontadoCentavos : 0;
  const podeCobrar = !!tp && !c.falhaBion && !credito && c.statusStripe === "lost" && (tp.status === null || tp.status === "falhou");
  const transf = c.transferenciaFalhaBion;
  const transfAgora = !credito && marcar && transf.possivel && transf.valorCentavos > 0;

  async function cobrarTaxas() {
    setEnviando(true);
    setErro(null);
    const resp = await chamarApi(`/api/admin/chargebacks/${encodeURIComponent(c.id)}/cobrar-taxas`, { method: "POST" });
    setEnviando(false);
    if (resp.erro) return setErro(resp.erro);
    onMudou();
  }

  async function enviar() {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    const rota = credito ? "credito-devolvido" : "falha-bion";
    const resp = await chamarApi(`/api/admin/chargebacks/${encodeURIComponent(c.id)}/${rota}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credito ? { motivo } : { falhaBion: marcar, motivo }),
    });
    setEnviando(false);
    // 502 da falha da BION: a marcação JÁ foi gravada (o que falhou foi a
    // transferência). Recarrega para o card não voltar a oferecer "Marcar
    // falha"/"Cobrar taxas" com estado velho.
    if (resp.status === 502 && rota === "falha-bion") onMudou();
    // Só fecha quando o servidor confirmou: sem `dados` não houve prova da ação.
    if (resp.erro || !resp.dados) return setErro(resp.erro || "O servidor não confirmou a ação.");
    setAberto(false);
    setMotivo("");
    onMudou();
  }

  return (
    <article className="ba-card space-y-2" data-tom={c.falhaBion ? "ok" : "alerta"} aria-label={`Chargeback ${c.stripeDisputeId}`}>
      <p className="ba-rotulo">{c.medico ?? "Médico não identificado"}</p>
      <p className="ba-numero text-2xl">{brl(c.valorCentavos)}</p>
      <p className="text-xs ba-texto-2">
        Stripe: {rotuloStripe(c.statusStripe)}
        {c.motivoStripe ? ` · ${rotuloMotivoStripe(c.motivoStripe)}` : ""}
      </p>
      <p className="text-sm">
        {c.semMedico ? (
          <>Sem médico vinculado (ex.: multa só da BION): nada é descontado.</>
        ) : c.statusStripe === "won" ? (
          <>
            Disputa ganha: nada é descontado.
            {c.creditoPendente ? " O desconto já tinha entrado num repasse: falta devolver ao médico (crédito manual)." : ""}
            {c.creditoDevolvidoEm ? ` Crédito devolvido. Motivo: ${c.creditoDevolvidoMotivo ?? ""}` : ""}
          </>
        ) : c.falhaBion ? (
          <>
            <b>Falha da BION</b>: nada é descontado do médico.
            {c.falhaBionPor ? ` Marcado por ${c.falhaBionPor}.` : ""}
            {c.falhaBionMotivo ? ` Motivo: ${c.falhaBionMotivo}` : ""}
            {c.transferenciaFalhaBion.enviadoEm ? (
              <> Transferido ao médico: <b>{brl(c.transferenciaFalhaBion.valorCentavos)}</b>.</>
            ) : c.transferenciaFalhaBion.status === "falhou" ? (
              <> A transferência ao médico falhou; confirmar de novo tenta outra vez (não paga duas vezes).</>
            ) : null}
          </>
        ) : tp ? (
          <>
            Taxas do chargeback: <b>{brl(tp.valorCentavos ?? c.taxaDisputaCentavos ?? 0)}</b> (a taxa do cartão já saiu na transferência; decisão de 27/11, alternativa B).{" "}
            {tp.status === "quitado"
              ? "Cobradas do médico."
              : tp.status === "aguardando_desconto"
                ? "Aguardando desconto nos próximos recebimentos do médico."
                : tp.status === "falhou"
                  ? `A cobrança falhou: ${tp.erro ?? "erro no Stripe"}.`
                  : tp.status === "cancelado"
                    ? "Cobrança cancelada (disputa ganha ou falha da BION)."
                    : tp.status === "sem_taxa"
                      ? "Sem taxa de contestação a cobrar."
                      : tp.status === "pendente"
                        ? "Cobrança em andamento."
                        : "Cobrança ainda não tentada."}
          </>
        ) : (
          <>
            Desconto no repasse: <b>{brl(c.descontoCentavos)}</b> (dispute fee do Stripe; a taxa do cartão já saiu no repasse).
          </>
        )}
      </p>
      {tp && recuperado > 0 ? (
        <p className="text-xs ba-texto-2">
          Já recuperado do médico: {brl(recuperado)}
          {tp.reversaoCentavos > 0 ? ` (reversão: ${brl(tp.reversaoCentavos)})` : ""}
          {tp.descontadoCentavos > 0 ? ` (desconto em recebimentos: ${brl(tp.descontadoCentavos)})` : ""}
          {credito ? " — falta devolver ao médico (crédito manual)." : ""}
        </p>
      ) : null}
      {erro && !aberto ? (
        <p className="text-sm" role="alert">
          {erro}
        </p>
      ) : null}
      {podeCobrar ? (
        <button type="button" className="ba-botao" disabled={enviando} onClick={() => void cobrarTaxas()}>
          {tp?.status === "falhou" ? "Tentar cobrar taxas de novo" : "Cobrar taxas do médico"}
        </button>
      ) : null}
      {c.semMedico ? null : (c.liquidado || recuperado > 0) && !credito ? (
        <p className="text-xs ba-texto-2">
          {recuperado > 0
            ? "As taxas já foram cobradas do médico: a marcação não pode mais mudar (ajuste manual)."
            : "O desconto já entrou num repasse: a marcação não pode mais mudar."}
        </p>
      ) : aberto ? (
        <div className="space-y-2">
          <label className="block text-sm" htmlFor={`motivo-${c.id}`}>
            Motivo {credito ? "(como o crédito foi devolvido)" : marcar ? "da falha da BION" : "para desmarcar"} (mínimo {MOTIVO_MIN} caracteres)
          </label>
          <textarea
            id={`motivo-${c.id}`}
            className="ba-entrada w-full"
            rows={3}
            maxLength={500}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
          {erro ? (
            <p className="text-sm" role="alert">
              {erro}
            </p>
          ) : null}
          {!credito && marcar ? (
            <p className="text-xs ba-texto-2">
              {transf.possivel ? (
                transf.valorCentavos > 0 ? (
                  <>Ao confirmar, a BION transfere <b>{brl(transf.valorCentavos)}</b> ao médico agora (taxa do cartão + taxa da disputa).</>
                ) : (
                  "Ao confirmar, nada é transferido: não há taxa a devolver."
                )
              ) : (
                "Só marca a falha: a transferência ao médico acontece quando a disputa for perdida."
              )}
            </p>
          ) : null}
          <div className="flex gap-2">
            <button type="button" className="ba-botao" disabled={enviando || motivo.trim().length < MOTIVO_MIN} onClick={() => void enviar()}>
              {credito ? "Confirmar crédito devolvido" : marcar ? (transfAgora ? `Confirmar e transferir ${brl(transf.valorCentavos)}` : "Confirmar falha da BION") : "Confirmar desmarcar"}
            </button>
            <button type="button" className="ba-botao ba-botao-secundario" onClick={() => setAberto(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="ba-botao ba-botao-secundario" onClick={() => setAberto(true)}>
          {credito ? "Registrar crédito devolvido" : marcar ? "Marcar falha da BION" : "Desmarcar falha da BION"}
        </button>
      )}
    </article>
  );
}
