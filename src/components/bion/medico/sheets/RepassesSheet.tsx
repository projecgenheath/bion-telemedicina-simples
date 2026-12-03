"use client";

import { useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Download, ExternalLink, RefreshCw, Wallet } from "lucide-react";
import type { ReembolsoWire, RetidoWire, TotaisWire, TransferenciaWire } from "@/lib/recebimento-modelo";
import { fmtCentavos } from "../metricas";
import { baixarCsvRepasse, csvDetalheRepasse, csvHistoricoRepasses, previaTemConteudo } from "../repasses-csv";
import { csvRepassesPlataforma, nomeCsvRepassesPlataforma } from "../repasses-csv-plataforma";
import {
  useRepasses,
  type ItemRepasseDetalhe,
  type ListaRepasses,
  type PreviaRepasseWire,
  type RepasseDetalhe,
  type RepasseResumo,
} from "../useDadosMedico";
import { SheetMedico } from "./SheetMedico";

const FUSO = "America/Sao_Paulo";

/** "2026-10-04" → "04/10/2026" (competência já é dia SP). */
function fmtCompetencia(dia: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : dia;
}

function fmtDataHora(iso: string | null | undefined) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      timeZone: FUSO,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

const ROTULO_TIPO: Record<string, string> = {
  consulta: "Consulta",
  multa_cancelamento: "Multa de cancelamento",
  multa_remarcacao: "Multa de remarcação",
  // Item do #70: renovação de receita paga (pode vir sem consulta).
  renovacao: "Renovação de receita",
};

const ROTULO_STATUS: Record<string, string> = {
  fechado: "Aguardando pagamento",
  pago: "Pago",
};

const ROTULO_MOTIVO: Record<string, string> = {
  reembolso: "Reembolso após o fechamento",
  saldo_anterior: "Saldo de ajuste anterior",
};

function SeloStatus({ status }: { status: string }) {
  const pago = status === "pago";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${
        pago
          ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
          : "bg-amber-500/15 text-amber-800 dark:text-amber-200"
      }`}
    >
      {ROTULO_STATUS[status] ?? status}
    </span>
  );
}

function LinhaValor({
  rotulo,
  valor,
  destaque,
  sinal,
}: {
  rotulo: string;
  valor: number;
  destaque?: boolean;
  /** Prefixo visual: "−" desconto, "+" acréscimo. O valor é sempre positivo. */
  sinal?: "−" | "+";
}) {
  if (valor === 0 && !destaque) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-bion-ink/75 dark:text-bion-paper/75">{rotulo}</span>
      <span className={`font-bold tabular-nums ${destaque ? "text-base" : ""}`}>
        {sinal ? `${sinal}${fmtCentavos(valor)}` : fmtCentavos(valor)}
      </span>
    </div>
  );
}

function TotaisCard({
  totais,
  titulo,
}: {
  totais: {
    brutoCentavos: number;
    comissaoCentavos: number;
    taxasCentavos: number;
    reembolsosCentavos: number;
    multasCentavos: number;
    ajustesCentavos: number;
    liquidoCentavos: number;
  };
  titulo?: string;
}) {
  return (
    <div className="bp-glass p-4 space-y-1.5">
      {titulo ? <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75 mb-2">{titulo}</div> : null}
      <LinhaValor rotulo="Bruto das consultas" valor={totais.brutoCentavos} />
      <LinhaValor rotulo="Comissão do app (10%)" valor={totais.comissaoCentavos} sinal="−" />
      <LinhaValor rotulo="Taxa do gateway" valor={totais.taxasCentavos} sinal="−" />
      <LinhaValor rotulo="Reembolsos (sua parte)" valor={totais.reembolsosCentavos} sinal="−" />
      <LinhaValor rotulo="Multas (sua parte, 50%)" valor={totais.multasCentavos} sinal="+" />
      <LinhaValor rotulo="Ajustes" valor={totais.ajustesCentavos} sinal="−" />
      <div className="border-t border-bion-ink/10 dark:border-white/10 pt-2 mt-2">
        <LinhaValor rotulo="Líquido" valor={totais.liquidoCentavos} destaque />
      </div>
    </div>
  );
}

function ItemLinha({
  tipo,
  data,
  paciente,
  liquidoCentavos,
}: {
  tipo: string;
  data?: string | null;
  paciente?: string | null;
  liquidoCentavos: number;
}) {
  // Renovação só por mensagem não tem consulta: o nome do paciente vem do
  // pedido; se não vier, mostra um texto neutro em vez de quebrar.
  const subtitulo = paciente || (tipo === "renovacao" ? "Pedido de renovação por mensagem" : null);
  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <div className="text-sm font-bold">{ROTULO_TIPO[tipo] ?? tipo}</div>
        {subtitulo ? <div className="text-xs text-bion-ink/75 dark:text-bion-paper/75 truncate">{subtitulo}</div> : null}
        <div className="text-xs text-bion-ink/70 dark:text-bion-paper/70">{fmtDataHora(data)}</div>
      </div>
      <div className="text-sm font-bold tabular-nums shrink-0">{fmtCentavos(liquidoCentavos)}</div>
    </li>
  );
}

function PreviaBloco({ previa }: { previa: PreviaRepasseWire }) {
  const vazia = previa.itens.length === 0 && previa.ajustes.every((a) => a.aplicadoCentavos === 0);
  if (vazia && previa.totais.liquidoCentavos === 0 && previa.ajustesPendentesRestantesCentavos === 0) {
    return (
      <div className="bp-glass p-4 text-sm text-bion-ink/75 dark:text-bion-paper/75">
        Nada a fechar hoje ainda. No modelo anterior (PIX), consultas pagas com desfecho entram no fechamento das 23:30
        (horário de Brasília). No modelo novo, o repasse vai para a sua conta Stripe depois da consulta realizada.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <TotaisCard totais={previa.totais} titulo={`Prévia de hoje · ${fmtCompetencia(previa.competencia)}`} />
      {previa.itens.length > 0 ? (
        <ul className="bp-glass divide-y divide-bion-ink/10 dark:divide-white/10 overflow-hidden">
          {previa.itens.map((i, idx) => (
            <ItemLinha key={`${i.tipo}-${i.data}-${idx}`} tipo={i.tipo} data={i.data} liquidoCentavos={i.liquidoCentavos} />
          ))}
        </ul>
      ) : null}
      {previa.ajustesPendentesRestantesCentavos > 0 ? (
        <p className="text-xs text-amber-800 dark:text-amber-200 px-1">
          Ainda restam {fmtCentavos(previa.ajustesPendentesRestantesCentavos)} de ajustes para descontar nos próximos
          repasses (cada fechado é pago inteiro).
        </p>
      ) : null}
    </div>
  );
}

function DetalheView({
  detalhe,
  onVoltar,
}: {
  detalhe: RepasseDetalhe;
  onVoltar: () => void;
}) {
  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onVoltar}
        className="inline-flex items-center gap-1 text-sm font-bold text-bion-sea dark:text-[#9dbcf7]"
      >
        <ChevronLeft className="w-4 h-4" aria-hidden /> Voltar à lista
      </button>

      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-lg font-black">{fmtCompetencia(detalhe.competencia)}</div>
          <div className="text-xs text-bion-ink/75 dark:text-bion-paper/75 mt-0.5">
            Fechado em {fmtDataHora(detalhe.fechadoEm)}
            {detalhe.pagoEm ? ` · Pago em ${fmtDataHora(detalhe.pagoEm)}` : ""}
          </div>
        </div>
        <SeloStatus status={detalhe.status} />
      </div>

      <TotaisCard totais={detalhe} />

      {detalhe.pixUsado ? (
        <div className="bp-glass p-4 text-sm space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75">PIX usado</div>
          <div className="font-bold">{detalhe.pixUsado.chaveMascarada}</div>
          {detalhe.pixUsado.titularNome ? (
            <div className="text-xs text-bion-ink/75 dark:text-bion-paper/75">{detalhe.pixUsado.titularNome}</div>
          ) : null}
        </div>
      ) : null}

      {detalhe.comprovanteUrl ? (
        <a
          href={detalhe.comprovanteUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="bp-acao w-full py-3 text-sm inline-flex items-center justify-center gap-2"
        >
          Ver comprovante <ExternalLink className="w-4 h-4" aria-hidden />
        </a>
      ) : null}

      {/* Exportação contábil deste repasse: CSV gerado no cliente com os
          itens e totais já carregados nesta tela (repasses-csv.ts). */}
      <button
        type="button"
        onClick={() => baixarCsvRepasse(`bion-repasse-${detalhe.competencia}.csv`, csvDetalheRepasse(detalhe))}
        className="w-full py-3 rounded-2xl border border-bion-ink/15 dark:border-white/15 text-sm font-bold inline-flex items-center justify-center gap-2"
      >
        <Download className="w-4 h-4" aria-hidden /> Exportar CSV deste repasse
      </button>

      {detalhe.itens.length > 0 ? (
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75 px-1 mb-2">
            Itens ({detalhe.itens.length})
          </div>
          <ul className="bp-glass divide-y divide-bion-ink/10 dark:divide-white/10 overflow-hidden">
            {detalhe.itens.map((i: ItemRepasseDetalhe, idx) => (
              <ItemLinha
                key={`${i.tipo}-${i.data}-${i.paciente}-${idx}`}
                tipo={i.tipo}
                data={i.data}
                paciente={i.paciente}
                liquidoCentavos={i.liquidoCentavos}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {detalhe.ajustes.length > 0 ? (
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75 px-1 mb-2">
            Ajustes aplicados
          </div>
          <ul className="bp-glass divide-y divide-bion-ink/10 dark:divide-white/10 overflow-hidden">
            {detalhe.ajustes.map((a, idx) => (
              <li key={`${a.motivo}-${a.criadoEm}-${idx}`} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold">{ROTULO_MOTIVO[a.motivo] ?? a.motivo}</div>
                  <div className="text-xs text-bion-ink/70 dark:text-bion-paper/70">{fmtDataHora(a.criadoEm)}</div>
                </div>
                <div className="text-sm font-bold tabular-nums shrink-0">−{fmtCentavos(a.valorAplicadoCentavos)}</div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Há repasse para o admin pagar (fechado aguardando pagamento, prévia de
 * hoje com líquido, ou saldo positivo)? É a condição REAL do alerta forte
 * de chave PIX: "sem chave o admin não consegue pagar" só é fato quando
 * existe pagamento esperando. Médico na cobrança direta (Stripe Connect,
 * 90% na conta conectada dele): as cobranças com stripeContaMedico ficam fora
 * da prévia, do saldo e dos repasses PIX (vão só no bloco "Valor cobrado direto
 * no Stripe"), então o alerta de chave PIX é pulado para ele; só aparece se
 * ainda houver dinheiro a receber por PIX (ex.: consultas antigas).
 */
function repasseParaPagar(lista: ListaRepasses): boolean {
  return (
    (lista.saldoCentavos ?? 0) > 0 ||
    (lista.previa?.totais.liquidoCentavos ?? 0) > 0 ||
    (lista.repasses ?? []).some((r) => r.status === "fechado" && r.liquidoCentavos > 0)
  );
}

/** Modelo novo ligado? O servidor manda `modelo` e os blocos próprios. */
function ehModeloPlataforma(lista: ListaRepasses): boolean {
  return lista.modelo === "plataforma" || Boolean(lista.retido || lista.transferencias || lista.reembolsos || lista.totais);
}

/** Há dados do modelo anterior para mostrar? No contrato novo esses campos saem. */
function temModeloAnterior(lista: ListaRepasses): boolean {
  return lista.modelo === "legado" || Boolean(lista.avisoModeloAnterior || lista.repasses?.length || lista.recebidoDiretoStripe);
}

/**
 * Histórico de repasses do médico: saldo, prévia de hoje, lista de fechados/pagos
 * e detalhe por competência. Abre a partir do perfil.
 */
export function RepassesSheet({
  aberto,
  onFechar,
  onAbrirRecebimento,
}: {
  aberto: boolean;
  onFechar: () => void;
  /** Atalho para cadastrar a chave PIX quando ainda não tem. */
  onAbrirRecebimento: () => void;
}) {
  const {
    lista,
    carregando,
    erro,
    recarregar,
    detalhe,
    detalheCarregando,
    detalheErro,
    carregarDetalhe,
    limparDetalhe,
  } = useRepasses();
  const [vista, setVista] = useState<"lista" | "detalhe">("lista");

  const abrirDetalhe = async (id: string) => {
    const r = await carregarDetalhe(id);
    if (r) setVista("detalhe");
  };

  const voltar = () => {
    setVista("lista");
    limparDetalhe();
  };

  return (
    <SheetMedico
      aberto={aberto}
      onFechar={onFechar}
      titulo="Histórico de repasses"
      subtitulo="Modelo anterior (PIX): fechamento diário às 23:30. Modelo novo: repasse após a consulta realizada."
    >
      {vista === "detalhe" && detalhe ? (
        <DetalheView detalhe={detalhe} onVoltar={voltar} />
      ) : (
        <div className="space-y-4" aria-busy={carregando}>
          {lista?.aviso ? (
            <p className="text-xs text-bion-ink/75 dark:text-bion-paper/75 leading-relaxed">{lista.aviso}</p>
          ) : null}

          {!lista && carregando ? (
            <div className="bp-glass p-5 space-y-3" role="status">
              <div className="h-8 w-40 rounded-lg bg-bion-ink/10 dark:bg-white/10 motion-safe:animate-pulse" />
              <div className="h-20 rounded-2xl bg-bion-ink/10 dark:bg-white/10 motion-safe:animate-pulse" />
              <span className="sr-only">Carregando repasses…</span>
            </div>
          ) : !lista && erro ? (
            <div className="bp-glass p-4" role="alert">
              <p className="text-sm font-semibold text-red-700 dark:text-red-300">{erro}</p>
              <button
                type="button"
                onClick={recarregar}
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-bion-sea dark:text-[#9dbcf7] underline underline-offset-2"
              >
                <RefreshCw className="w-4 h-4" aria-hidden /> Tentar de novo
              </button>
            </div>
          ) : lista ? (
            <>
              {temModeloAnterior(lista) ? (
                <div className="bp-glass-marinho p-5 text-white">
                  <div className="text-xs font-bold uppercase tracking-wider text-white/90">Saldo a receber (modelo anterior)</div>
                  <div className="mt-1 text-3xl font-black tabular-nums">{fmtCentavos(lista.saldoCentavos ?? 0)}</div>
                  <p className="mt-2 text-xs text-white/90 leading-relaxed">
                    Modelo anterior (PIX): soma dos repasses já fechados (ainda não pagos) com a prévia de hoje. Cada repasse
                    fechado é pago inteiro; ajustes que ainda restam só saem dos próximos repasses.
                  </p>
                </div>
              ) : null}

              {lista.retido ? <RetidoPlataformaBloco dados={lista.retido} /> : null}
              {lista.totais ? <TotaisPlataformaBloco dados={lista.totais} /> : null}
              {lista.transferencias && lista.transferencias.length > 0 ? (
                <TransferenciasBloco itens={lista.transferencias} />
              ) : null}
              {lista.reembolsos && lista.reembolsos.length > 0 ? <ReembolsosBloco itens={lista.reembolsos} /> : null}

              {/* Exportação contábil do modelo novo (formato do Jurídico,
                  02/12/2026): uma linha por transferência/reembolso/retido e
                  5 totais. Gerada no cliente com o que a folha já carregou. */}
              {ehModeloPlataforma(lista) ? (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => baixarCsvRepasse(nomeCsvRepassesPlataforma(), csvRepassesPlataforma(lista))}
                    className="w-full py-3 rounded-2xl border border-bion-ink/15 dark:border-white/15 text-sm font-bold inline-flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" aria-hidden /> Exportar CSV (últimos 200 lançamentos)
                  </button>
                  <p className="text-xs text-bion-ink/70 dark:text-bion-paper/70 px-1">
                    Extrato de controle para o seu contador, não é nota fiscal. O resumo acima e o arquivo podem divergir:
                    o resumo inclui transferências pendentes e que falharam, e o arquivo separa o que foi enviado. As
                    duas listas vêm limitadas aos 200 lançamentos mais recentes; por isso o arquivo não é o extrato
                    completo.
                  </p>
                </div>
              ) : null}

              {temModeloAnterior(lista) && !lista.temChavePix && repasseParaPagar(lista) ? (
                <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex gap-3" role="status">
                  <AlertTriangle className="w-5 h-5 shrink-0 text-amber-800 dark:text-amber-200" aria-hidden />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-amber-900 dark:text-amber-100">Cadastre sua chave PIX</div>
                    <p className="text-xs text-amber-900/80 dark:text-amber-100/80 mt-1">
                      Sem chave cadastrada o admin não consegue pagar o repasse.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onFechar();
                        onAbrirRecebimento();
                      }}
                      className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-bion-sea dark:text-[#9dbcf7]"
                    >
                      <Wallet className="w-4 h-4" aria-hidden /> Ir para Recebimento (PIX)
                    </button>
                  </div>
                </div>
              ) : temModeloAnterior(lista) && !lista.temChavePix ? (
                // Sem repasse esperando pagamento, a falta da chave não
                // bloqueia nada: nota informativa (sem alarme), com o
                // atalho para cadastrar quando o médico quiser.
                <div className="bp-glass p-4 flex gap-3" role="status">
                  <Wallet className="w-5 h-5 shrink-0 text-bion-sea dark:text-[#9dbcf7]" aria-hidden />
                  <div className="min-w-0">
                    <div className="text-sm font-bold">Chave PIX de recebimento</div>
                    <p className="text-xs text-bion-ink/75 dark:text-bion-paper/75 mt-1">
                      Os repasses são pagos na chave PIX cadastrada. No momento você não tem repasse esperando
                      pagamento, então nada está bloqueado — cadastre a chave quando quiser.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onFechar();
                        onAbrirRecebimento();
                      }}
                      className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-bion-sea dark:text-[#9dbcf7]"
                    >
                      <Wallet className="w-4 h-4" aria-hidden /> Ir para Recebimento (PIX)
                    </button>
                  </div>
                </div>
              ) : null}

              {lista.previa ? <PreviaBloco previa={lista.previa} /> : null}

              <RecebidoDiretoBloco dados={lista.recebidoDiretoStripe} />

              {temModeloAnterior(lista) ? (
              <div>
                <div className="flex items-center justify-between gap-2 px-1 mb-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75">
                    Histórico
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        baixarCsvRepasse(`bion-repasses-${Date.now()}.csv`, csvHistoricoRepasses(lista.previa!, lista.repasses ?? []))
                      }
                      disabled={(lista.repasses ?? []).length === 0 && !lista.previa}
                      aria-label="Exportar histórico de repasses em CSV"
                      className="p-2 rounded-full bg-bion-ink/8 dark:bg-white/10 disabled:opacity-50"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={recarregar}
                      disabled={carregando}
                      aria-label="Atualizar lista de repasses"
                      className="p-2 rounded-full bg-bion-ink/8 dark:bg-white/10"
                    >
                      <RefreshCw className={`w-4 h-4 ${carregando ? "motion-safe:animate-spin" : ""}`} />
                    </button>
                  </div>
                </div>

                {(lista.repasses ?? []).length === 0 ? (
                  <div className="bp-glass p-5 text-sm text-bion-ink/75 dark:text-bion-paper/75 text-center">
                    Nenhum repasse ainda.
                  </div>
                ) : (
                  <ul className="bp-glass divide-y divide-bion-ink/10 dark:divide-white/10 overflow-hidden">
                    {(lista.repasses ?? []).map((r: RepasseResumo) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          onClick={() => void abrirDetalhe(r.id)}
                          disabled={detalheCarregando}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left"
                        >
                          <span className="flex-1 min-w-0">
                            <span className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold">{fmtCompetencia(r.competencia)}</span>
                              <SeloStatus status={r.status} />
                            </span>
                            <span className="block text-xs text-bion-ink/75 dark:text-bion-paper/75 mt-0.5">
                              {r.itens} {r.itens === 1 ? "item" : "itens"}
                              {r.pagoEm ? ` · pago em ${fmtDataHora(r.pagoEm)}` : r.fechadoEm ? ` · fechado em ${fmtDataHora(r.fechadoEm)}` : ""}
                            </span>
                          </span>
                          <span className="text-sm font-black tabular-nums shrink-0">{fmtCentavos(r.liquidoCentavos)}</span>
                          <ChevronRight className="w-4 h-4 opacity-70 shrink-0" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {detalheErro ? (
                  <p className="mt-2 text-xs font-semibold text-red-700 dark:text-red-300" role="alert">
                    {detalheErro}
                  </p>
                ) : null}
              </div>
              ) : null}
            </>
          ) : null}
        </div>
      )}
    </SheetMedico>
  );
}

const ROTULO_DIRETO: Record<string, string> = { consulta: "Consulta", renovacao: "Renovação", multa_remarcacao: "Taxa de remarcação" };

/**
 * Resumo do modelo novo (contrato, seção 2: `totais`). A rota já devolvia
 * esses números e a folha não mostrava nenhum: o médico via as listas de
 * retido/transferências/reembolsos e não o total. Campos vêm calculados do
 * servidor; a tela só exibe.
 */
function TotaisPlataformaBloco({ dados }: { dados: TotaisWire }) {
  return (
    <div className="bp-glass p-4 space-y-1.5" aria-label="Resumo do modelo novo">
      <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75 mb-2">
        Resumo (modelo novo)
      </div>
      <LinhaValor rotulo="Bruto das consultas" valor={dados.brutoCentavos} />
      <LinhaValor rotulo="Comissão do app (10%)" valor={dados.comissaoCentavos} sinal="−" />
      <LinhaValor rotulo="Taxa do cartão" valor={dados.taxasCentavos} sinal="−" />
      <LinhaValor rotulo="Multas (sua parte)" valor={dados.multasCentavos} sinal="+" />
      <LinhaValor rotulo="Reembolsos (sua parte)" valor={dados.reembolsosCentavos} sinal="−" />
      {dados.descontoChargebackCentavos > 0 ? (
        <LinhaValor rotulo="Desconto de chargeback" valor={dados.descontoChargebackCentavos} sinal="−" />
      ) : null}
      <div className="border-t border-bion-ink/10 dark:border-white/10 pt-2 mt-2">
        <LinhaValor rotulo="Líquido (sua parte)" valor={dados.liquidoCentavos} destaque />
      </div>
    </div>
  );
}

/**
 * Valor RETIDO na conta da plataforma (modelo novo, decisão do Alisson de
 * 21/11/2026): o paciente paga na marcação e o dinheiro fica na plataforma
 * até a consulta terminar; depois da consulta realizada, 90% menos a taxa do
 * cartão vai para a conta Stripe do médico. Mesmo desenho do bloco de
 * cobrança direta abaixo — só dados e textos novos.
 */
function RetidoPlataformaBloco({ dados }: { dados: RetidoWire }) {
  return (
    <div className="bp-glass p-4" aria-label="Valor retido na plataforma">
      <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75">
        Retido na plataforma (modelo novo)
      </div>
      <div className="mt-1 text-xl font-black tabular-nums">{fmtCentavos(dados.totalCentavos)}</div>
      <p className="mt-1 text-xs text-bion-ink/75 dark:text-bion-paper/75">{dados.aviso}</p>
      {dados.itens.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm">
          {dados.itens.map((i) => (
            <li key={i.consultaId} className="flex justify-between gap-2 tabular-nums">
              <span>
                Consulta · {fmtDataHora(i.dataInicio)} · {ROTULO_DESFECHO_DADOS[i.desfecho] ?? i.desfecho}
              </span>
              <span className="text-right">
                <span className="block">{fmtCentavos(i.valorCentavos)}</span>
                <span className="block text-xs text-bion-ink/60 dark:text-bion-paper/60">
                  previsto {fmtCentavos(i.previstoCentavos)}
                  {i.taxaCentavos === null ? " (taxa do cartão ainda não informada)" : ""}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-bion-ink/70 dark:text-bion-paper/70">
          Nenhuma consulta paga aguardando atendimento na plataforma agora.
        </p>
      )}
    </div>
  );
}

/** Rótulos do desfecho que vem no bloco `retido` (contrato, seção 2). */
const ROTULO_DESFECHO_DADOS: Record<string, string> = {
  sem_desfecho: "aguardando a consulta",
  realizada: "realizada",
  falta_paciente: "falta do paciente",
  falha_tecnica: "falha técnica",
  falta_medico: "falta do médico",
  encerrada: "cancelada/remarcada",
};

const ROTULO_TIPO_TRANSFERENCIA: Record<string, string> = {
  consulta: "Consulta",
  multa_cancelamento: "Multa de cancelamento",
  multa_remarcacao: "Multa de remarcação",
};

const ROTULO_STATUS_TRANSFERENCIA: Record<string, string> = {
  pendente: "pendente",
  enviada: "enviada",
  falhou: "falhou",
  descontada: "descontada (taxas de chargeback)",
};

/** Transferências do modelo novo (parte do Admin; vazio enquanto a tabela não existir). */
function TransferenciasBloco({ itens }: { itens: TransferenciaWire[] }) {
  return (
    <div className="bp-glass p-4" aria-label="Transferências do modelo novo">
      <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75">
        Transferências (modelo novo)
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {itens.map((t) => (
          <li key={t.id} className="flex justify-between gap-2 tabular-nums">
            <span>
              {ROTULO_TIPO_TRANSFERENCIA[t.tipo] ?? t.tipo} · {fmtDataHora(t.criadaEm)} ·{" "}
              {ROTULO_STATUS_TRANSFERENCIA[t.status] ?? t.status}
              {t.descontoChargebackCentavos > 0 ? ` · desconto chargeback (${fmtCentavos(t.descontoChargebackCentavos)})` : ""}
            </span>
            <span>{fmtCentavos(t.liquidoCentavos - t.descontoChargebackCentavos)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Reembolsos do modelo novo: a taxa do cartão nunca volta e sai do médico. */
function ReembolsosBloco({ itens }: { itens: ReembolsoWire[] }) {
  return (
    <div className="bp-glass p-4" aria-label="Reembolsos do modelo novo">
      <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75">
        Reembolsos (modelo novo)
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {itens.map((r) => (
          <li key={`${r.consultaId}-${r.criadoEm}`} className="flex justify-between gap-2 tabular-nums">
            <span>
              Reembolso · {fmtDataHora(r.processadoEm ?? r.criadoEm)}
              {!r.processadoEm ? " · aprovado, aguardando processamento" : ""}
              {r.taxaNaoDevolvidaCentavos > 0
                ? ` · taxa do cartão não devolvida (${fmtCentavos(r.taxaNaoDevolvidaCentavos)})`
                : ""}
              {!r.processadoEm && r.previsaoDescontoCentavos > 0
                ? ` · desconto previsto (${fmtCentavos(r.previsaoDescontoCentavos)}), não confirmado`
                : ""}
              {r.processadoEm && r.transferidaAoMedico && r.descontadoDoMedicoCentavos === 0
                ? " · reversão não efetivada"
                : ""}
            </span>
            <span>{fmtCentavos(r.valorCentavos)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Valor COBRADO direto na conta Stripe do médico (bruto do paciente menos
 * reembolsos; ANTES da application fee de 10% e da taxa do Stripe, que o
 * Stripe desconta lá). Informativo, fora do saldo PIX. Não é o valor recebido.
 */
function RecebidoDiretoBloco({ dados }: { dados: ListaRepasses["recebidoDiretoStripe"] }) {
  if (!dados || dados.itens.length === 0) return null;
  return (
    <div className="bp-glass p-4" aria-label="Valor cobrado direto no Stripe">
      <div className="text-xs font-bold uppercase tracking-wider text-bion-ink/75 dark:text-bion-paper/75">
        Valor cobrado direto no Stripe
      </div>
      <div className="mt-1 text-xl font-black tabular-nums">{fmtCentavos(dados.totais.liquidoCentavos)}</div>
      <p className="mt-1 text-xs text-bion-ink/75 dark:text-bion-paper/75">{dados.aviso}</p>
      <ul className="mt-3 space-y-1 text-sm">
        {dados.itens.map((i, n) => (
          <li key={`${i.data}-${n}`} className="flex justify-between gap-2 tabular-nums">
            <span>
              {ROTULO_DIRETO[i.tipo] ?? i.tipo} · {fmtDataHora(i.data)}
            </span>
            <span>
              {fmtCentavos(i.brutoCentavos)}
              {i.reembolsosCentavos > 0 ? ` (−${fmtCentavos(i.reembolsosCentavos)} reembolso)` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
