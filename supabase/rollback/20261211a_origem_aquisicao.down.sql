-- =====================================================================
-- BION — Reversão da OrigemAquisicao (migration 20261211a).
-- =====================================================================
-- Só remove a tabela criada pela migration. Nenhum dado de outra tabela é
-- tocado. Depois de rever, o rastreamento vira no-op (as rotas tratam erro) e
-- o app continua funcionando; o relatório de campanha fica vazio.
-- =====================================================================

DROP TABLE IF EXISTS public."OrigemAquisicao";