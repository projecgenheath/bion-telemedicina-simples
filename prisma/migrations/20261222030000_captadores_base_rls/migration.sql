-- =====================================================================
-- BION — Captadores (PR 2 — schema + RLS, carteira de 12 meses e sessão por CPF).
-- Migration: 20261222030000_captadores_base_rls
-- =====================================================================
-- 100% ADITIVA e idempotente:
--   - Cria as tabelas PerfilCaptador, PacienteSemConta,
--     VinculoCaptadorPaciente, RepasseCaptador, ComissaoCaptador,
--     SessaoPacienteCpf e TentativaAcessoPaciente;
--   - Cria o índice único PARCIAL que garante só UM vínculo "ativo" por CPF;
--   - Adiciona colunas anuláveis em Consulta (captadorId, pacienteSemContaId,
--     vinculoCaptadorId);
--   - Não altera nem apaga nenhum dado ou histórico existente;
--   - Habilita ROW LEVEL SECURITY (deny-by-default) e revoga todos os
--     privilégios de anon e authenticated em todas as tabelas novas
--     (acesso exclusivo pelo servidor via Prisma).
--
-- CPF nunca em texto puro: "cpfCifrado" = AES-256-GCM (cofre);
-- "cpfHash" = HMAC-SHA256 dos 11 dígitos.
--
-- ⚠️ NÃO aplicada em produção. Aplicar somente após revisão e ok
-- explícito do Alisson.
-- =====================================================================

-- 1) PerfilCaptador
CREATE TABLE IF NOT EXISTS public."PerfilCaptador" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pendente',
    "slug" TEXT NOT NULL,
    "nomeExibicao" TEXT NOT NULL,
    "telefoneContato" TEXT,
    "cpfCifrado" TEXT,
    "cpfHash" TEXT,
    "tipoChavePix" TEXT,
    "chavePix" TEXT,
    "aprovadoPorId" TEXT,
    "aprovadoEm" TIMESTAMP(3),
    "rejeitadoEm" TIMESTAMP(3),
    "suspensoEm" TIMESTAMP(3),
    "motivoStatus" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerfilCaptador_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PerfilCaptador_usuarioId_key" ON public."PerfilCaptador"("usuarioId");
CREATE UNIQUE INDEX IF NOT EXISTS "PerfilCaptador_slug_key" ON public."PerfilCaptador"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "PerfilCaptador_cpfHash_key" ON public."PerfilCaptador"("cpfHash");
CREATE INDEX IF NOT EXISTS "PerfilCaptador_status_idx" ON public."PerfilCaptador"("status");

ALTER TABLE public."PerfilCaptador" DROP CONSTRAINT IF EXISTS "PerfilCaptador_usuarioId_fkey";
ALTER TABLE public."PerfilCaptador" ADD CONSTRAINT "PerfilCaptador_usuarioId_fkey"
  FOREIGN KEY ("usuarioId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."PerfilCaptador" DROP CONSTRAINT IF EXISTS "PerfilCaptador_aprovadoPorId_fkey";
ALTER TABLE public."PerfilCaptador" ADD CONSTRAINT "PerfilCaptador_aprovadoPorId_fkey"
  FOREIGN KEY ("aprovadoPorId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."PerfilCaptador" DROP CONSTRAINT IF EXISTS "PerfilCaptador_status_check";
ALTER TABLE public."PerfilCaptador" ADD CONSTRAINT "PerfilCaptador_status_check"
  CHECK ("status" IN ('pendente', 'aprovado', 'rejeitado', 'suspenso'));

ALTER TABLE public."PerfilCaptador" DROP CONSTRAINT IF EXISTS "PerfilCaptador_slug_check";
ALTER TABLE public."PerfilCaptador" ADD CONSTRAINT "PerfilCaptador_slug_check"
  CHECK ("slug" ~ '^[a-z0-9]([a-z0-9-]{1,48}[a-z0-9])$');

ALTER TABLE public."PerfilCaptador" DROP CONSTRAINT IF EXISTS "PerfilCaptador_tipoChavePix_check";
ALTER TABLE public."PerfilCaptador" ADD CONSTRAINT "PerfilCaptador_tipoChavePix_check"
  CHECK ("tipoChavePix" IS NULL OR "tipoChavePix" IN ('cpf', 'cnpj', 'email', 'telefone', 'aleatoria'));

-- 2) PacienteSemConta
CREATE TABLE IF NOT EXISTS public."PacienteSemConta" (
    "id" TEXT NOT NULL,
    "cpfHash" TEXT NOT NULL,
    "cpfCifrado" TEXT NOT NULL,
    "cpfUltimos4" TEXT,
    "nomeCompleto" TEXT NOT NULL,
    "dataNascimento" DATE NOT NULL,
    "telefone" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PacienteSemConta_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PacienteSemConta_cpfHash_key" ON public."PacienteSemConta"("cpfHash");

ALTER TABLE public."PacienteSemConta" DROP CONSTRAINT IF EXISTS "PacienteSemConta_cpfUltimos4_check";
ALTER TABLE public."PacienteSemConta" ADD CONSTRAINT "PacienteSemConta_cpfUltimos4_check"
  CHECK ("cpfUltimos4" IS NULL OR "cpfUltimos4" ~ '^[0-9]{4}$');

-- 3) VinculoCaptadorPaciente (carteira de 12 meses)
CREATE TABLE IF NOT EXISTS public."VinculoCaptadorPaciente" (
    "id" TEXT NOT NULL,
    "captadorId" TEXT NOT NULL,
    "pacienteSemContaId" TEXT,
    "cpfHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'reservado',
    "consultaOrigemId" TEXT,
    "reservadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ativadoEm" TIMESTAMP(3),
    "expiraEm" TIMESTAMP(3),
    "canceladoEm" TIMESTAMP(3),
    "motivoCancelamento" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VinculoCaptadorPaciente_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VinculoCaptadorPaciente_captadorId_status_idx" ON public."VinculoCaptadorPaciente"("captadorId", "status");
CREATE INDEX IF NOT EXISTS "VinculoCaptadorPaciente_cpfHash_status_idx" ON public."VinculoCaptadorPaciente"("cpfHash", "status");
CREATE INDEX IF NOT EXISTS "VinculoCaptadorPaciente_pacienteSemContaId_idx" ON public."VinculoCaptadorPaciente"("pacienteSemContaId");
CREATE INDEX IF NOT EXISTS "VinculoCaptadorPaciente_consultaOrigemId_idx" ON public."VinculoCaptadorPaciente"("consultaOrigemId");
CREATE INDEX IF NOT EXISTS "VinculoCaptadorPaciente_status_expiraEm_idx" ON public."VinculoCaptadorPaciente"("status", "expiraEm");

-- Só UM captador com vínculo ATIVO por CPF ao mesmo tempo (impede roubo de paciente).
-- Vínculos reservado/expirado/cancelado podem se repetir para o mesmo CPF.
CREATE UNIQUE INDEX IF NOT EXISTS "VinculoCaptadorPaciente_cpfHash_ativo_key"
  ON public."VinculoCaptadorPaciente"("cpfHash")
  WHERE "status" = 'ativo';

ALTER TABLE public."VinculoCaptadorPaciente" DROP CONSTRAINT IF EXISTS "VinculoCaptadorPaciente_captadorId_fkey";
ALTER TABLE public."VinculoCaptadorPaciente" ADD CONSTRAINT "VinculoCaptadorPaciente_captadorId_fkey"
  FOREIGN KEY ("captadorId") REFERENCES public."PerfilCaptador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."VinculoCaptadorPaciente" DROP CONSTRAINT IF EXISTS "VinculoCaptadorPaciente_pacienteSemContaId_fkey";
ALTER TABLE public."VinculoCaptadorPaciente" ADD CONSTRAINT "VinculoCaptadorPaciente_pacienteSemContaId_fkey"
  FOREIGN KEY ("pacienteSemContaId") REFERENCES public."PacienteSemConta"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."VinculoCaptadorPaciente" DROP CONSTRAINT IF EXISTS "VinculoCaptadorPaciente_consultaOrigemId_fkey";
ALTER TABLE public."VinculoCaptadorPaciente" ADD CONSTRAINT "VinculoCaptadorPaciente_consultaOrigemId_fkey"
  FOREIGN KEY ("consultaOrigemId") REFERENCES public."Consulta"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."VinculoCaptadorPaciente" DROP CONSTRAINT IF EXISTS "VinculoCaptadorPaciente_status_check";
ALTER TABLE public."VinculoCaptadorPaciente" ADD CONSTRAINT "VinculoCaptadorPaciente_status_check"
  CHECK ("status" IN ('reservado', 'ativo', 'expirado', 'cancelado'));

-- Vínculo ativo sempre tem ativação e prazo; prazo depois da ativação.
ALTER TABLE public."VinculoCaptadorPaciente" DROP CONSTRAINT IF EXISTS "VinculoCaptadorPaciente_ativo_datas_check";
ALTER TABLE public."VinculoCaptadorPaciente" ADD CONSTRAINT "VinculoCaptadorPaciente_ativo_datas_check"
  CHECK ("status" <> 'ativo' OR ("ativadoEm" IS NOT NULL AND "expiraEm" IS NOT NULL));

ALTER TABLE public."VinculoCaptadorPaciente" DROP CONSTRAINT IF EXISTS "VinculoCaptadorPaciente_expira_depois_check";
ALTER TABLE public."VinculoCaptadorPaciente" ADD CONSTRAINT "VinculoCaptadorPaciente_expira_depois_check"
  CHECK ("expiraEm" IS NULL OR "ativadoEm" IS NULL OR "expiraEm" > "ativadoEm");

-- 4) RepasseCaptador (repasse manual)
CREATE TABLE IF NOT EXISTS public."RepasseCaptador" (
    "id" TEXT NOT NULL,
    "captadorId" TEXT NOT NULL,
    "valorTotalCentavos" INTEGER NOT NULL DEFAULT 0,
    "quantidadeConsultas" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'aberto',
    "observacao" TEXT,
    "comprovanteRef" TEXT,
    "tipoChavePix" TEXT,
    "chavePix" TEXT,
    "criadoPorId" TEXT,
    "pagoPorId" TEXT,
    "pagoEm" TIMESTAMP(3),
    "canceladoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RepasseCaptador_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RepasseCaptador_captadorId_status_idx" ON public."RepasseCaptador"("captadorId", "status");

ALTER TABLE public."RepasseCaptador" DROP CONSTRAINT IF EXISTS "RepasseCaptador_captadorId_fkey";
ALTER TABLE public."RepasseCaptador" ADD CONSTRAINT "RepasseCaptador_captadorId_fkey"
  FOREIGN KEY ("captadorId") REFERENCES public."PerfilCaptador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."RepasseCaptador" DROP CONSTRAINT IF EXISTS "RepasseCaptador_criadoPorId_fkey";
ALTER TABLE public."RepasseCaptador" ADD CONSTRAINT "RepasseCaptador_criadoPorId_fkey"
  FOREIGN KEY ("criadoPorId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."RepasseCaptador" DROP CONSTRAINT IF EXISTS "RepasseCaptador_pagoPorId_fkey";
ALTER TABLE public."RepasseCaptador" ADD CONSTRAINT "RepasseCaptador_pagoPorId_fkey"
  FOREIGN KEY ("pagoPorId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."RepasseCaptador" DROP CONSTRAINT IF EXISTS "RepasseCaptador_status_check";
ALTER TABLE public."RepasseCaptador" ADD CONSTRAINT "RepasseCaptador_status_check"
  CHECK ("status" IN ('aberto', 'pago', 'cancelado'));

ALTER TABLE public."RepasseCaptador" DROP CONSTRAINT IF EXISTS "RepasseCaptador_valores_check";
ALTER TABLE public."RepasseCaptador" ADD CONSTRAINT "RepasseCaptador_valores_check"
  CHECK ("valorTotalCentavos" >= 0 AND "quantidadeConsultas" >= 0);

-- 5) ComissaoCaptador (7,5% fixo = 50% dos 15% brutos da BION)
CREATE TABLE IF NOT EXISTS public."ComissaoCaptador" (
    "id" TEXT NOT NULL,
    "captadorId" TEXT NOT NULL,
    "consultaId" TEXT NOT NULL,
    "pagamentoId" TEXT,
    "vinculoId" TEXT,
    "repasseCaptadorId" TEXT,
    "baseCalculoCentavos" INTEGER NOT NULL,
    "percentualBps" INTEGER NOT NULL DEFAULT 750,
    "valorCentavos" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'prevista',
    "confirmadaEm" TIMESTAMP(3),
    "estornadaEm" TIMESTAMP(3),
    "pagaEm" TIMESTAMP(3),
    "motivoEstorno" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ComissaoCaptador_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ComissaoCaptador_consultaId_key" ON public."ComissaoCaptador"("consultaId");
CREATE INDEX IF NOT EXISTS "ComissaoCaptador_captadorId_status_idx" ON public."ComissaoCaptador"("captadorId", "status");
CREATE INDEX IF NOT EXISTS "ComissaoCaptador_pagamentoId_idx" ON public."ComissaoCaptador"("pagamentoId");
CREATE INDEX IF NOT EXISTS "ComissaoCaptador_vinculoId_idx" ON public."ComissaoCaptador"("vinculoId");
CREATE INDEX IF NOT EXISTS "ComissaoCaptador_repasseCaptadorId_idx" ON public."ComissaoCaptador"("repasseCaptadorId");

ALTER TABLE public."ComissaoCaptador" DROP CONSTRAINT IF EXISTS "ComissaoCaptador_captadorId_fkey";
ALTER TABLE public."ComissaoCaptador" ADD CONSTRAINT "ComissaoCaptador_captadorId_fkey"
  FOREIGN KEY ("captadorId") REFERENCES public."PerfilCaptador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."ComissaoCaptador" DROP CONSTRAINT IF EXISTS "ComissaoCaptador_consultaId_fkey";
ALTER TABLE public."ComissaoCaptador" ADD CONSTRAINT "ComissaoCaptador_consultaId_fkey"
  FOREIGN KEY ("consultaId") REFERENCES public."Consulta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."ComissaoCaptador" DROP CONSTRAINT IF EXISTS "ComissaoCaptador_pagamentoId_fkey";
ALTER TABLE public."ComissaoCaptador" ADD CONSTRAINT "ComissaoCaptador_pagamentoId_fkey"
  FOREIGN KEY ("pagamentoId") REFERENCES public."Pagamento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."ComissaoCaptador" DROP CONSTRAINT IF EXISTS "ComissaoCaptador_vinculoId_fkey";
ALTER TABLE public."ComissaoCaptador" ADD CONSTRAINT "ComissaoCaptador_vinculoId_fkey"
  FOREIGN KEY ("vinculoId") REFERENCES public."VinculoCaptadorPaciente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."ComissaoCaptador" DROP CONSTRAINT IF EXISTS "ComissaoCaptador_repasseCaptadorId_fkey";
ALTER TABLE public."ComissaoCaptador" ADD CONSTRAINT "ComissaoCaptador_repasseCaptadorId_fkey"
  FOREIGN KEY ("repasseCaptadorId") REFERENCES public."RepasseCaptador"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."ComissaoCaptador" DROP CONSTRAINT IF EXISTS "ComissaoCaptador_status_check";
ALTER TABLE public."ComissaoCaptador" ADD CONSTRAINT "ComissaoCaptador_status_check"
  CHECK ("status" IN ('prevista', 'confirmada', 'estornada', 'paga'));

ALTER TABLE public."ComissaoCaptador" DROP CONSTRAINT IF EXISTS "ComissaoCaptador_valores_check";
ALTER TABLE public."ComissaoCaptador" ADD CONSTRAINT "ComissaoCaptador_valores_check"
  CHECK ("baseCalculoCentavos" >= 0 AND "valorCentavos" >= 0 AND "percentualBps" >= 0 AND "percentualBps" <= 10000);

-- 6) SessaoPacienteCpf (sessão curta por CPF + data de nascimento)
CREATE TABLE IF NOT EXISTS public."SessaoPacienteCpf" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "cpfHash" TEXT NOT NULL,
    "pacienteSemContaId" TEXT,
    "consultaId" TEXT,
    "escopo" TEXT NOT NULL DEFAULT 'consulta',
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "revogadaEm" TIMESTAMP(3),
    "ipHash" TEXT,
    "userAgent" TEXT,
    "ultimoUsoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SessaoPacienteCpf_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SessaoPacienteCpf_tokenHash_key" ON public."SessaoPacienteCpf"("tokenHash");
CREATE INDEX IF NOT EXISTS "SessaoPacienteCpf_cpfHash_idx" ON public."SessaoPacienteCpf"("cpfHash");
CREATE INDEX IF NOT EXISTS "SessaoPacienteCpf_pacienteSemContaId_idx" ON public."SessaoPacienteCpf"("pacienteSemContaId");
CREATE INDEX IF NOT EXISTS "SessaoPacienteCpf_consultaId_idx" ON public."SessaoPacienteCpf"("consultaId");
CREATE INDEX IF NOT EXISTS "SessaoPacienteCpf_expiraEm_idx" ON public."SessaoPacienteCpf"("expiraEm");

ALTER TABLE public."SessaoPacienteCpf" DROP CONSTRAINT IF EXISTS "SessaoPacienteCpf_pacienteSemContaId_fkey";
ALTER TABLE public."SessaoPacienteCpf" ADD CONSTRAINT "SessaoPacienteCpf_pacienteSemContaId_fkey"
  FOREIGN KEY ("pacienteSemContaId") REFERENCES public."PacienteSemConta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."SessaoPacienteCpf" DROP CONSTRAINT IF EXISTS "SessaoPacienteCpf_consultaId_fkey";
ALTER TABLE public."SessaoPacienteCpf" ADD CONSTRAINT "SessaoPacienteCpf_consultaId_fkey"
  FOREIGN KEY ("consultaId") REFERENCES public."Consulta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."SessaoPacienteCpf" DROP CONSTRAINT IF EXISTS "SessaoPacienteCpf_escopo_check";
ALTER TABLE public."SessaoPacienteCpf" ADD CONSTRAINT "SessaoPacienteCpf_escopo_check"
  CHECK ("escopo" IN ('consulta', 'portal'));

-- Sessão de escopo "consulta" sempre aponta para uma consulta.
ALTER TABLE public."SessaoPacienteCpf" DROP CONSTRAINT IF EXISTS "SessaoPacienteCpf_escopo_consulta_check";
ALTER TABLE public."SessaoPacienteCpf" ADD CONSTRAINT "SessaoPacienteCpf_escopo_consulta_check"
  CHECK ("escopo" <> 'consulta' OR "consultaId" IS NOT NULL);

-- 7) TentativaAcessoPaciente (trava de 5 erros + auditoria)
CREATE TABLE IF NOT EXISTS public."TentativaAcessoPaciente" (
    "id" TEXT NOT NULL,
    "cpfHash" TEXT,
    "ipHash" TEXT NOT NULL,
    "rota" TEXT NOT NULL,
    "sucesso" BOOLEAN NOT NULL DEFAULT false,
    "motivo" TEXT,
    "bloqueadoAte" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TentativaAcessoPaciente_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TentativaAcessoPaciente_cpfHash_criadoEm_idx" ON public."TentativaAcessoPaciente"("cpfHash", "criadoEm");
CREATE INDEX IF NOT EXISTS "TentativaAcessoPaciente_ipHash_criadoEm_idx" ON public."TentativaAcessoPaciente"("ipHash", "criadoEm");

ALTER TABLE public."TentativaAcessoPaciente" DROP CONSTRAINT IF EXISTS "TentativaAcessoPaciente_rota_check";
ALTER TABLE public."TentativaAcessoPaciente" ADD CONSTRAINT "TentativaAcessoPaciente_rota_check"
  CHECK ("rota" IN ('link_consulta', 'portal_cpf'));

-- 8) Colunas aditivas anuláveis em Consulta
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "captadorId" TEXT;
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "pacienteSemContaId" TEXT;
ALTER TABLE public."Consulta" ADD COLUMN IF NOT EXISTS "vinculoCaptadorId" TEXT;

CREATE INDEX IF NOT EXISTS "Consulta_captadorId_idx" ON public."Consulta"("captadorId");
CREATE INDEX IF NOT EXISTS "Consulta_pacienteSemContaId_idx" ON public."Consulta"("pacienteSemContaId");
CREATE INDEX IF NOT EXISTS "Consulta_vinculoCaptadorId_idx" ON public."Consulta"("vinculoCaptadorId");

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_captadorId_fkey";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_captadorId_fkey"
  FOREIGN KEY ("captadorId") REFERENCES public."PerfilCaptador"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_pacienteSemContaId_fkey";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_pacienteSemContaId_fkey"
  FOREIGN KEY ("pacienteSemContaId") REFERENCES public."PacienteSemConta"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."Consulta" DROP CONSTRAINT IF EXISTS "Consulta_vinculoCaptadorId_fkey";
ALTER TABLE public."Consulta" ADD CONSTRAINT "Consulta_vinculoCaptadorId_fkey"
  FOREIGN KEY ("vinculoCaptadorId") REFERENCES public."VinculoCaptadorPaciente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 9) RLS deny-by-default em todas as tabelas novas (padrão BION — só servidor via Prisma)
ALTER TABLE public."PerfilCaptador" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."PerfilCaptador" FROM anon, authenticated;

ALTER TABLE public."PacienteSemConta" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."PacienteSemConta" FROM anon, authenticated;

ALTER TABLE public."VinculoCaptadorPaciente" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."VinculoCaptadorPaciente" FROM anon, authenticated;

ALTER TABLE public."RepasseCaptador" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."RepasseCaptador" FROM anon, authenticated;

ALTER TABLE public."ComissaoCaptador" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."ComissaoCaptador" FROM anon, authenticated;

ALTER TABLE public."SessaoPacienteCpf" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."SessaoPacienteCpf" FROM anon, authenticated;

ALTER TABLE public."TentativaAcessoPaciente" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."TentativaAcessoPaciente" FROM anon, authenticated;
