-- =====================================================================
-- BION — Taxa da BION 10% → 15% (PR 1: snapshot da comissão no Pagamento)
-- Migration: 20261222014500_pagamento_snapshot_comissao_bion
-- =====================================================================
-- ADITIVA e idempotente:
--   - Adiciona em "Pagamento" as colunas anuláveis "comissaoBionPct"
--     (pontos percentuais inteiros) e "comissaoBionCentavos";
--   - Preenche o snapshot de 10% SOMENTE nos pagamentos já confirmados
--     (Pagamento.status = 'confirmado' é o status de "pago" no projeto;
--     "Pagamento.valor" é em REAIS, Float) — mesma conta do código:
--     centavos = Math.round(valor × 100); comissão = Math.round(centavos × 10 / 100);
--   - Não altera nem apaga nenhum outro dado.
--
-- ⚠️ NÃO aplicada em produção. Aplicar somente após revisão e ok
-- explícito do Alisson. Aplicar ANTES do deploy do código novo, para que
-- nenhum pagamento antigo confirmado fique sem snapshot.
-- =====================================================================

ALTER TABLE public."Pagamento" ADD COLUMN IF NOT EXISTS "comissaoBionPct" INTEGER;
ALTER TABLE public."Pagamento" ADD COLUMN IF NOT EXISTS "comissaoBionCentavos" INTEGER;

UPDATE public."Pagamento"
SET "comissaoBionPct" = 10,
    "comissaoBionCentavos" = ROUND(ROUND("valor"::numeric * 100) * 10 / 100)::integer
WHERE "status" = 'confirmado'
  AND "comissaoBionPct" IS NULL;
