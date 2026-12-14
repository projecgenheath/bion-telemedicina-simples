-- =====================================================================
-- BION — Origem de aquisição do paciente (campanhas de anúncio).
-- Dono: Programador.
-- Migration: 20261211a
-- =====================================================================
-- Pedido do Alisson (11/12): medir quais campanhas trazem pacientes, com
-- cadastro, consulta paga e receita por campanha, sem mandar dado de saúde
-- para plataforma de anúncio.
--
-- Esta tabela guarda, por paciente, SÓ o toque de campanha:
--   - utm_source/medium/campaign/content/term, fbclid, gclid, ttclid;
--   - landing e referrer (host/caminho, sem query);
--   - primeiro e último toque;
--   - evidência do consentimento de medição (versão e data).
-- NÃO guarda CPF, telefone, data de nascimento, dado clínico, especialidade,
-- motivo de consulta nem conteúdo de mensagem.
--
-- A linha só é criada quando o paciente aceita a medição no aviso de cookies
-- (ou liga em Privacidade → Medição de anúncios). Quem recusa não tem linha e
-- não aparece no relatório de campanha.
--
-- Aditiva e idempotente: só cria a tabela "OrigemAquisicao". Nenhuma tabela
-- existente muda. RLS ligada negando tudo para anon/authenticated (mesmo
-- padrão da "PreferenciaUsuario"); o app acessa só pelo servidor, filtrando
-- pelo usuário da sessão (/api/paciente/consentimento-marketing e
-- /api/admin/aquisicao).
--
-- Reversão: supabase/rollback/20261211a_origem_aquisicao.down.sql
-- Sem BEGIN/COMMIT (o apply_migration já roda numa transação).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public."OrigemAquisicao" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "origem" TEXT,
    "midia" TEXT,
    "campanha" TEXT,
    "conteudo" TEXT,
    "termo" TEXT,
    "fbclid" TEXT,
    "gclid" TEXT,
    "ttclid" TEXT,
    "landing" TEXT,
    "referrer" TEXT,
    "primeiroEm" TIMESTAMP(3) NOT NULL,
    "ultimoEm" TIMESTAMP(3) NOT NULL,
    "consentimentoMarketing" BOOLEAN NOT NULL DEFAULT false,
    "consentimentoVersao" TEXT,
    "consentimentoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OrigemAquisicao_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "OrigemAquisicao_usuarioId_key"
  ON public."OrigemAquisicao"("usuarioId");
CREATE INDEX IF NOT EXISTS "OrigemAquisicao_campanha_criadoEm_idx"
  ON public."OrigemAquisicao"("campanha", "criadoEm");
CREATE INDEX IF NOT EXISTS "OrigemAquisicao_origem_criadoEm_idx"
  ON public."OrigemAquisicao"("origem", "criadoEm");
CREATE INDEX IF NOT EXISTS "OrigemAquisicao_criadoEm_idx"
  ON public."OrigemAquisicao"("criadoEm");

ALTER TABLE public."OrigemAquisicao" DROP CONSTRAINT IF EXISTS "OrigemAquisicao_usuarioId_fkey";
ALTER TABLE public."OrigemAquisicao" ADD CONSTRAINT "OrigemAquisicao_usuarioId_fkey"
  FOREIGN KEY ("usuarioId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS negando tudo por padrão (o app acessa só pelo servidor).
ALTER TABLE public."OrigemAquisicao" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."OrigemAquisicao" FROM anon, authenticated;

COMMENT ON TABLE public."OrigemAquisicao" IS
  'Origem de aquisição por paciente (UTM/click ids, primeiro e último toque, consentimento). Sem dado de saúde. Migration 20261211a. Só servidor.';

-- Verificação:
--   SELECT relrowsecurity FROM pg_class WHERE relname = 'OrigemAquisicao';            -- true
--   SELECT count(*) FROM pg_policies WHERE tablename = 'OrigemAquisicao';             -- 0
--   SELECT has_table_privilege('authenticated', 'public."OrigemAquisicao"', 'SELECT'); -- false