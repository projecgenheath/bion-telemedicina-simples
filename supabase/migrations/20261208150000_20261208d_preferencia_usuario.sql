-- =====================================================================
-- BION — Preferências da conta saem do aparelho. Dono: Programador.
-- Migration: 20261208d
-- =====================================================================
-- Pedido do Alisson (08/12): o que é escolha do usuário não pode ficar só
-- no localStorage do aparelho. Esta tabela guarda, por conta:
--   - tema (claro/escuro) e densidade da tela (todos os papéis);
--   - tour inicial já visto;
--   - médico: parâmetros da grade da agenda (início, fim, duração da
--     consulta, intervalo e pausa diária) — apontado no PR #285.
-- Nada clínico, nada de motivoConsulta, nada de documento, nada de telefone.
--
-- Aditiva e idempotente: só cria a tabela "PreferenciaUsuario". Nenhuma
-- tabela existente muda. Sem view, sem função, sem policy para
-- anon/authenticated: RLS ligada negando tudo (mesmo padrão da
-- "AtalhoMedico"); o app acessa só pelo servidor, que filtra pelo usuário
-- da sessão (/api/conta/preferencias). Nem o admin lê a linha de outra
-- pessoa por esta rota.
--
-- ⚠️ NÃO aplicada. Aplicar em produção só com o ok do Alisson, depois do
-- backup. Pode ser aplicada antes OU depois do merge: sem a tabela a rota
-- responde erro e o app continua usando o que está no aparelho (nada se
-- perde; a migração do aparelho roda na próxima abertura).
-- Reversão: supabase/rollback/20261208d_preferencia_usuario.down.sql
-- Sem BEGIN/COMMIT (o apply_migration já roda numa transação).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public."PreferenciaUsuario" (
    "userId" TEXT NOT NULL,
    "dados" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "atualizadoEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PreferenciaUsuario_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE public."PreferenciaUsuario" DROP CONSTRAINT IF EXISTS "PreferenciaUsuario_userId_fkey";
ALTER TABLE public."PreferenciaUsuario" ADD CONSTRAINT "PreferenciaUsuario_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Objeto JSON pequeno (o servidor já limita a 8 KB; aqui é a trava final).
ALTER TABLE public."PreferenciaUsuario" DROP CONSTRAINT IF EXISTS "PreferenciaUsuario_dados_check";
ALTER TABLE public."PreferenciaUsuario" ADD CONSTRAINT "PreferenciaUsuario_dados_check"
  CHECK (jsonb_typeof("dados") = 'object' AND pg_column_size("dados") <= 16384);

-- RLS negando tudo por padrão (o app acessa só pelo servidor).
ALTER TABLE public."PreferenciaUsuario" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."PreferenciaUsuario" FROM anon, authenticated;

COMMENT ON TABLE public."PreferenciaUsuario" IS
  'Preferências da conta (tema, densidade, tour, grade da agenda do médico). Migration 20261208d. Só servidor.';

-- Verificação:
--   SELECT relrowsecurity FROM pg_class WHERE relname = 'PreferenciaUsuario';            -- true
--   SELECT count(*) FROM pg_policies WHERE tablename = 'PreferenciaUsuario';             -- 0
--   SELECT has_table_privilege('authenticated', 'public."PreferenciaUsuario"', 'SELECT'); -- false
