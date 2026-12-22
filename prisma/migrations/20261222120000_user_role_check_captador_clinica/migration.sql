-- =====================================================================
-- BION — User.role: incluir CLINICA e CAPTADOR na constraint User_role_check
-- Migration: 20261222120000_user_role_check_captador_clinica
-- =====================================================================
-- Em produção, POST /api/captador/cadastro falhava com 500 (PostgresError
-- 23514): a constraint "User_role_check" em public."User" só aceitava
-- ('PACIENTE', 'MEDICO', 'ADMIN'). Esta migration a recria aceitando também
-- 'CLINICA' e 'CAPTADOR'.
--
-- Idempotente: pode rodar mais de uma vez sem erro.
-- Não altera nem apaga nenhum dado.
--
-- ⚠️ NÃO aplicada em produção. Aplicar somente após ok explícito do Alisson.
-- =====================================================================

ALTER TABLE public."User" DROP CONSTRAINT IF EXISTS "User_role_check";
ALTER TABLE public."User" ADD CONSTRAINT "User_role_check" CHECK (role IN ('PACIENTE', 'MEDICO', 'ADMIN', 'CLINICA', 'CAPTADOR'));
