"use client";

import { PagamentoNoApp } from "../PagamentoNoApp";

/** Cartão aberto na própria tela, logo após reservar o horário. Só cartão; não abre outra página. */
export function PagamentoReservado({ consultaId, onFechar }: { consultaId: string; onFechar: () => void }) {
  return (
    <div className="bp-glass p-5 text-bion-ink dark:text-bion-paper space-y-3">
      <div className="font-bold">Pagamento da consulta</div>
      <p className="text-sm">Reservei o horário. Nada é cobrado até você concluir o cartão aqui.</p>
      <PagamentoNoApp alvo={{ consultaId }} consultaIdVolta={consultaId} />
      <button type="button" onClick={onFechar} className="text-sm font-bold underline">
        Agora não
      </button>
      <p className="text-xs opacity-80">Se fechar, você paga depois em Minhas consultas.</p>
    </div>
  );
}
