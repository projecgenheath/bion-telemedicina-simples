-- =====================================================================
-- BION — B2B Clínicas Parceiras (PR 1 — modelagem base).
-- Migration: 20261219170000_b2b_clinicas_base
-- =====================================================================
-- 100% ADITIVA e idempotente:
--   - Cria as tabelas Clinica, UsuarioClinica, ClinicaMedico,
--     PacienteClinica, AcessoConsulta e SessaoPacienteLink;
--   - Adiciona colunas anuláveis em Consulta e Pagamento;
--   - Não altera nem apaga nenhum dado ou histórico existente;
--   - Habilita ROW LEVEL SECURITY (deny-by-default) e revoga todos os
--     privilégios de anon e authenticated em todas as tabelas novas
--     (acesso exclusivo pelo servidor via Prisma).
--
-- ⚠️ NÃO aplicada em produção. Aplicar somente após revisão e ok
-- explícito do Alisson, depois de backup.
-- =====================================================================

-- 1) Clinica
CREATE TABLE IF NOT EXISTS public."Clinica" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "emailContato" TEXT,
    "telefoneContato" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ativa',
    "modoCobranca" TEXT NOT NULL DEFAULT 'externa',
    "stripeAccountId" TEXT,
    "stripeChargesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "stripeDetailsSubmitted" BOOLEAN NOT NULL DEFAULT false,
    "stripeOnboardingCompleto" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Clinica_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Clinica_cnpj_key" ON public."Clinica"("cnpj");
CREATE UNIQUE INDEX IF NOT EXISTS "Clinica_stripeAccountId_key" ON public."Clinica"("stripeAccountId");
CREATE INDEX IF NOT EXISTS "Clinica_status_idx" ON public."Clinica"("status");

ALTER TABLE public."Clinica" DROP CONSTRAINT IF EXISTS "Clinica_status_check";
ALTER TABLE public."Clinica" ADD CONSTRAINT "Clinica_status_check"
  CHECK ("status" IN ('ativa', 'suspensa'));

ALTER TABLE public."Clinica" DROP CONSTRAINT IF EXISTS "Clinica_modoCobranca_check";
ALTER TABLE public."Clinica" ADD CONSTRAINT "Clinica_modoCobranca_check"
  CHECK ("modoCobranca" IN ('externa', 'stripe'));

-- 2) UsuarioClinica
CREATE TABLE IF NOT EXISTS public."UsuarioClinica" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clinicaId" TEXT NOT NULL,
    "papel" TEXT NOT NULL DEFAULT 'gestor',
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UsuarioClinica_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UsuarioClinica_userId_clinicaId_key" ON public."UsuarioClinica"("userId", "clinicaId");
CREATE INDEX IF NOT EXISTS "UsuarioClinica_clinicaId_idx" ON public."UsuarioClinica"("clinicaId");

ALTER TABLE public."UsuarioClinica" DROP CONSTRAINT IF EXISTS "UsuarioClinica_userId_fkey";
ALTER TABLE public."UsuarioClinica" ADD CONSTRAINT "UsuarioClinica_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."UsuarioClinica" DROP CONSTRAINT IF EXISTS "UsuarioClinica_clinicaId_fkey";
ALTER TABLE public."UsuarioClinica" ADD CONSTRAINT "UsuarioClinica_clinicaId_fkey"
  FOREIGN KEY ("clinicaId") REFERENCES public."Clinica"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."UsuarioClinica" DROP CONSTRAINT IF EXISTS "UsuarioClinica_papel_check";
ALTER TABLE public."UsuarioClinica" ADD CONSTRAINT "UsuarioClinica_papel_check"
  CHECK ("papel" IN ('gestor', 'recepcao'));

-- 3) ClinicaMedico
CREATE TABLE IF NOT EXISTS public."ClinicaMedico" (
    "id" TEXT NOT NULL,
    "clinicaId" TEXT NOT NULL,
    "medicoId" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "valorCentavos" INTEGER,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClinicaMedico_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ClinicaMedico_clinicaId_medicoId_key" ON public."ClinicaMedico"("clinicaId", "medicoId");
CREATE INDEX IF NOT EXISTS "ClinicaMedico_medicoId_idx" ON public."ClinicaMedico"("medicoId");

ALTER TABLE public."ClinicaMedico" DROP CONSTRAINT IF EXISTS "ClinicaMedico_clinicaId_fkey";
ALTER TABLE public."ClinicaMedico" ADD CONSTRAINT "ClinicaMedico_clinicaId_fkey"
  FOREIGN KEY ("clinicaId") REFERENCES public."Clinica"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."ClinicaMedico" DROP CONSTRAINT IF EXISTS "ClinicaMedico_medicoId_fkey";
ALTER TABLE public."ClinicaMedico" ADD CONSTRAINT "ClinicaMedico_medicoId_fkey"
  FOREIGN KEY ("medicoId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."ClinicaMedico" DROP CONSTRAINT IF EXISTS "ClinicaMedico_valorCentavos_check";
ALTER TABLE public."ClinicaMedico" ADD CONSTRAINT "ClinicaMedico_valorCentavos_check"
  CHECK ("valorCentavos" IS NULL OR "valorCentavos" >= 0);

-- 4) PacienteClinica
CREATE TABLE IF NOT EXISTS public."PacienteClinica" (
    "id" TEXT NOT NULL,
    "clinicaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cpfCifrado" TEXT NOT NULL,
    "cpfHash" TEXT NOT NULL,
    "dataNascimento" DATE NOT NULL,
    "userId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PacienteClinica_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PacienteClinica_clinicaId_cpfHash_key" ON public."PacienteClinica"("clinicaId", "cpfHash");
CREATE INDEX IF NOT EXISTS "PacienteClinica_userId_idx" ON public."PacienteClinica"("userId");

ALTER TABLE public."PacienteClinica" DROP CONSTRAINT IF EXISTS "PacienteClinica_clinicaId_fkey";
ALTER TABLE public."PacienteClinica" ADD CONSTRAINT "PacienteClinica_clinicaId_fkey"
  FOREIGN KEY ("clinicaId") REFERENCES public."Clinica"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."PacienteClinica" DROP CONSTRAINT IF EXISTS "PacienteClinica_userId_fkey";
ALTER TABLE public."PacienteClinica" ADD CONSTRAINT "PacienteClinica_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 5) Colunas aditivas anuláveis em Consulta
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "clinicaId" TEXT;
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "pacienteClinicaId" TEXT;
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "origem" TEXT;
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "cobranca" TEXT;
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "agendadoPorUserId" TEXT;
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "pagamentoConfirmadoEm" TIMESTAMP(3);
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "pagamentoConfirmadoPorUserId" TEXT;

CREATE INDEX IF NOT EXISTS "Consulta_clinicaId_idx" ON public."Consulta"("clinicaId");
CREATE INDEX IF NOT EXISTS "Consulta_pacienteClinicaId_idx" ON public."Consulta"("pacienteClinicaId");

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_clinicaId_fkey";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_clinicaId_fkey"
  FOREIGN KEY ("clinicaId") REFERENCES public."Clinica"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_pacienteClinicaId_fkey";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_pacienteClinicaId_fkey"
  FOREIGN KEY ("pacienteClinicaId") REFERENCES public."PacienteClinica"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_agendadoPorUserId_fkey";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_agendadoPorUserId_fkey"
  FOREIGN KEY ("agendadoPorUserId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_pagamentoConfirmadoPorUserId_fkey";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_pagamentoConfirmadoPorUserId_fkey"
  FOREIGN KEY ("pagamentoConfirmadoPorUserId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_origem_check";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_origem_check"
  CHECK ("origem" IS NULL OR "origem" IN ('b2c', 'clinica'));

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_cobranca_check";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_cobranca_check"
  CHECK ("cobranca" IS NULL OR "cobranca" IN ('externa', 'stripe'));

-- 6) AcessoConsulta
CREATE TABLE IF NOT EXISTS public."AcessoConsulta" (
    "id" TEXT NOT NULL,
    "consultaId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "revogadoEm" TIMESTAMP(3),
    "tentativasFalhas" INTEGER NOT NULL DEFAULT 0,
    "bloqueadoAte" TIMESTAMP(3),
    "ultimoAcessoEm" TIMESTAMP(3),
    "reemitidoPorUserId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AcessoConsulta_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AcessoConsulta_consultaId_key" ON public."AcessoConsulta"("consultaId");
CREATE UNIQUE INDEX IF NOT EXISTS "AcessoConsulta_tokenHash_key" ON public."AcessoConsulta"("tokenHash");
CREATE INDEX IF NOT EXISTS "AcessoConsulta_expiraEm_idx" ON public."AcessoConsulta"("expiraEm");

ALTER TABLE public."AcessoConsulta" DROP CONSTRAINT IF EXISTS "AcessoConsulta_consultaId_fkey";
ALTER TABLE public."AcessoConsulta" ADD CONSTRAINT "AcessoConsulta_consultaId_fkey"
  FOREIGN KEY ("consultaId") REFERENCES public."Consulta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."AcessoConsulta" DROP CONSTRAINT IF EXISTS "AcessoConsulta_reemitidoPorUserId_fkey";
ALTER TABLE public."AcessoConsulta" ADD CONSTRAINT "AcessoConsulta_reemitidoPorUserId_fkey"
  FOREIGN KEY ("reemitidoPorUserId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 7) SessaoPacienteLink
CREATE TABLE IF NOT EXISTS public."SessaoPacienteLink" (
    "id" TEXT NOT NULL,
    "acessoId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "aceiteLgpdEm" TIMESTAMP(3),
    "aceiteTeleconsultaEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SessaoPacienteLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SessaoPacienteLink_tokenHash_key" ON public."SessaoPacienteLink"("tokenHash");
CREATE INDEX IF NOT EXISTS "SessaoPacienteLink_acessoId_idx" ON public."SessaoPacienteLink"("acessoId");
CREATE INDEX IF NOT EXISTS "SessaoPacienteLink_expiraEm_idx" ON public."SessaoPacienteLink"("expiraEm");

ALTER TABLE public."SessaoPacienteLink" DROP CONSTRAINT IF EXISTS "SessaoPacienteLink_acessoId_fkey";
ALTER TABLE public."SessaoPacienteLink" ADD CONSTRAINT "SessaoPacienteLink_acessoId_fkey"
  FOREIGN KEY ("acessoId") REFERENCES public."AcessoConsulta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 8) Coluna aditiva anulável em Pagamento
ALTER TABLE public."Pagamento" ADD COLUMN IF NOT EXISTS "recebedorClinicaId" TEXT;
CREATE INDEX IF NOT EXISTS "Pagamento_recebedorClinicaId_idx" ON public."Pagamento"("recebedorClinicaId");

ALTER TABLE public."Pagamento" DROP CONSTRAINT IF EXISTS "Pagamento_recebedorClinicaId_fkey";
ALTER TABLE public."Pagamento" ADD CONSTRAINT "Pagamento_recebedorClinicaId_fkey"
  FOREIGN KEY ("recebedorClinicaId") REFERENCES public."Clinica"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 9) RLS deny-by-default em todas as tabelas novas (padrão BION — só servidor via Prisma)
ALTER TABLE public."Clinica" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."Clinica" FROM anon, authenticated;

ALTER TABLE public."UsuarioClinica" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."UsuarioClinica" FROM anon, authenticated;

ALTER TABLE public."ClinicaMedico" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."ClinicaMedico" FROM anon, authenticated;

ALTER TABLE public."PacienteClinica" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."PacienteClinica" FROM anon, authenticated;

ALTER TABLE public."AcessoConsulta" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."AcessoConsulta" FROM anon, authenticated;

ALTER TABLE public."SessaoPacienteLink" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."SessaoPacienteLink" FROM anon, authenticated;
