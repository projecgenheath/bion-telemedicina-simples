"use client";

import { SheetAdmin } from "../ui/SheetAdmin";
import { ChipEstado } from "../ui/ChipEstado";
import { Esqueleto, EstadoErro } from "../ui/Estados";
import { estadoConsulta, estadoRepasse } from "../rotulos";
import { brl, competenciaCurta } from "../tempo";
import { Composicao, quando } from "./partes";
import { useRecurso } from "./recurso";
import { rotuloAjuste, rotuloItem } from "./formatos";
import type { RepasseDetalhe } from "./tipos";

/**
 * Detalhe do repasse (GET /api/admin/repasses/[id]), só leitura. Não há
 * pagamento por aqui nem chave PIX/comprovante: o médico recebe só pelo Stripe.
 */
export function DetalheRepasse({ id, agora, onFechar }: { id: string | null; agora: number; onFechar: () => void; onMudou?: () => void }) {
  const det = useRecurso<{ repasse: RepasseDetalhe }>(id ? `/api/admin/repasses/${encodeURIComponent(id)}` : null);
  const r = det.dados?.repasse ?? null;

  return (
    <SheetAdmin
      aberto={Boolean(id)}
      onFechar={onFechar}
      titulo={r?.medico ?? "Repasse"}
      descricao={r ? `Competência ${competenciaCurta(r.competencia, agora)}` : undefined}
    >
      {!r && det.carregando ? (
        <Esqueleto variante="lista" quantidade={3} rotulo="Carregando o repasse…" />
      ) : det.erro && !r ? (
        <EstadoErro mensagem={det.erro} onTentar={det.recarregar} />
      ) : r ? (
        <ConteudoDetalhe r={r} agora={agora} />
      ) : null}
    </SheetAdmin>
  );
}

function ConteudoDetalhe({ r, agora }: { r: RepasseDetalhe; agora: number }) {
  const pago = r.status === "pago";
  return (
    <div className="space-y-4">
      <div className="ba-card" data-tom={pago ? "ok" : "dinheiro"} data-denso="true">
        <div className="flex items-center justify-between gap-2">
          <ChipEstado estado={estadoRepasse(r.status)} />
          <span className="text-xs ba-texto-2">{r.fechadoEm ? `fechado ${quando(r.fechadoEm, agora).toLowerCase()}` : null}</span>
        </div>
        <p className="ba-numero text-3xl mt-2">{brl(r.liquidoCentavos)}</p>
        <p className="text-xs ba-texto-2">
          {r.itens.length} {r.itens.length === 1 ? "item" : "itens"} · bruto {brl(r.brutoCentavos)}
        </p>
        {pago ? (
          <p className="text-xs ba-texto-2 mt-1">
            Pago {quando(r.pagoEm, agora).toLowerCase()}
            {r.pagoPor ? ` por ${r.pagoPor}` : ""}
          </p>
        ) : null}
      </div>

      <section className="ba-card" data-denso="true" aria-label="Composição do valor">
        <h3 className="ba-rotulo mb-2">Composição</h3>
        <Composicao t={r} />
      </section>

      <section className="ba-card" data-denso="true" aria-label="Itens do repasse">
        <h3 className="ba-rotulo mb-2">Itens ({r.itens.length})</h3>
        {r.itens.length === 0 ? (
          <p className="text-sm ba-texto-2">Sem itens (só ajustes).</p>
        ) : (
          <ul className="divide-y divide-[color:var(--ba-borda)]">
            {r.itens.map((i) => (
              <li key={i.id} className="py-2 flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold break-words">{i.paciente}</p>
                  <p className="text-xs ba-texto-2">
                    {i.tipo === "renovacao"
                      ? `${rotuloItem(i.tipo)} · ${quando(i.dataConsulta, agora)}`
                      : `${rotuloItem(i.tipo)} · ${i.especialidade} · ${quando(i.dataConsulta, agora)}`}
                  </p>
                  {i.tipo !== "renovacao" && <ChipEstado estado={estadoConsulta(i.statusConsulta)} className="mt-1" />}
                </div>
                <span className="text-sm font-bold tabular-nums shrink-0">{brl(i.liquidoCentavos)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {r.ajustes.length ? (
        <section className="ba-card" data-denso="true" aria-label="Descontos aplicados">
          <h3 className="ba-rotulo mb-2">Descontos ({r.ajustes.length})</h3>
          <ul className="divide-y divide-[color:var(--ba-borda)]">
            {r.ajustes.map((a) => (
              <li key={a.id} className="py-2 flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold">{rotuloAjuste(a.motivo, a.renovacao)}</p>
                  <p className="text-xs ba-texto-2">
                    {quando(a.criadoEm, agora)}
                    {a.valorAplicadoCentavos != null && a.valorAplicadoCentavos !== a.valorCentavos ? ` · aplicado ${brl(a.valorAplicadoCentavos)} de ${brl(a.valorCentavos)}` : ""}
                  </p>
                </div>
                <span className="text-sm font-bold tabular-nums shrink-0">− {brl(a.valorAplicadoCentavos ?? a.valorCentavos)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
