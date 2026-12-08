-- =====================================================================
-- BION — Cadastro completo de paciente e de médico. Dono: Cadastro/Auth.
-- Migration: 20261208c
-- =====================================================================
-- Pedido do Alisson (08/12): o cadastro do paciente e o do médico estavam
-- curtos demais. O paciente passa a informar o endereço (CEP, logradouro,
-- número, complemento, bairro, cidade e UF — exigido em receita/atestado
-- e na identificação do paciente da telemedicina). O médico passa a se
-- cadastrar sozinho (fica "pendente" até a administração aprovar) e
-- informa CPF e, se tiver, o RQE da especialidade. CRM e UF continuam na
-- coluna "crm" (formato "CRM 12345 GO", igual ao cadastro do admin).
--
-- Aditiva e idempotente: só colunas novas TEXT NOT NULL DEFAULT '' (as
-- linhas existentes ficam com ''). Nenhuma coluna existente muda, nenhuma
-- tabela nova, RLS intacta (as duas tabelas já negam anon/authenticated e
-- o app acessa só pelo servidor).
--
-- ⚠️ Aplicar em produção ANTES do merge, só com o ok do Alisson (o Prisma
-- do app novo já lê estas colunas; sem elas, as telas que leem o perfil
-- dão erro "column does not exist").
-- Reversão: supabase/rollback/20261208c_cadastro_completo.down.sql
-- Sem BEGIN/COMMIT (o apply_migration já roda numa transação).
-- =====================================================================

ALTER TABLE public."PerfilPaciente"
  ADD COLUMN IF NOT EXISTS "cep"         TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "logradouro"  TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "numero"      TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "complemento" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "bairro"      TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "cidade"      TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "uf"          TEXT NOT NULL DEFAULT '';

COMMENT ON COLUMN public."PerfilPaciente"."cep" IS 'CEP do endereço do paciente, "00000-000" ('''' = não informado). Cadastro completo, 08/12/2026.';
COMMENT ON COLUMN public."PerfilPaciente"."uf" IS 'Sigla da UF do endereço do paciente (GO, SP…).';

ALTER TABLE public."PerfilMedico"
  ADD COLUMN IF NOT EXISTS "cpf" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "rqe" TEXT NOT NULL DEFAULT '';

COMMENT ON COLUMN public."PerfilMedico"."cpf" IS 'CPF do médico, "000.000.000-00" ('''' = não informado). Dado pessoal: nunca entra no diretório público.';
COMMENT ON COLUMN public."PerfilMedico"."rqe" IS 'RQE (Registro de Qualificação de Especialista), opcional.';
