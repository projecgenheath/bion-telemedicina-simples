-- =====================================================================
-- BION — Modelos de evolução do médico saem do aparelho. Dono: Médicos.
-- Migration: 20261129a
-- =====================================================================
-- Decisão do Alisson (29/11): o texto clínico dos modelos de evolução não
-- pode ficar só no localStorage do aparelho (sem prazo e sem limpeza no
-- logout). Vai para a conta do médico, na tabela que já guarda os atalhos
-- (modelos de mensagem, kits e pacotes) — mesmo formato: JSON em TEXT.
--
-- Aditiva e idempotente: uma coluna nova em "AtalhoMedico". Nenhuma coluna
-- existente muda, nenhuma tabela nova, RLS intacta (a tabela já nega
-- anon/authenticated e o app acessa só pelo servidor).
--
-- ⚠️ Aplicar em produção ANTES do merge, só com o ok do Alisson.
-- Reversão: ALTER TABLE public."AtalhoMedico" DROP COLUMN IF EXISTS "modelosEvolucao";
-- Sem BEGIN/COMMIT (o apply_migration já roda numa transação).
-- =====================================================================

ALTER TABLE public."AtalhoMedico"
  ADD COLUMN IF NOT EXISTS "modelosEvolucao" TEXT NOT NULL DEFAULT '[]';

COMMENT ON COLUMN public."AtalhoMedico"."modelosEvolucao" IS
  'Modelos pessoais de evolução do médico (JSON). Decisão de 29/11: texto clínico fica no banco, não só no aparelho.';