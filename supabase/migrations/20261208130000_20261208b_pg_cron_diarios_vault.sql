-- =====================================================================
-- 20261208b_pg_cron_diarios_vault.sql — conserta os 4 jobs diários do pg_cron
-- (bion-fechar-repasses, bion-descarte-retencao, bion-lgpd-pendencias,
-- bion-reembolsos-stripe): mesmos horários, mas agora chamam as rotas
-- /api/cron/* da Vercel com o Bearer lido do Vault (bion_cron_secret), do
-- mesmo jeito que bion-toque / bion-lembretes / bion-espera-medico (20261208a).
--
-- ⚠️ NÃO APLICADA. SÓ APLICAR COM O OK DO ALISSON (dois destes jobs mexem
-- com dinheiro/Stripe e LGPD). Análise do que a 1ª execução faria:
-- ver a descrição do PR.
--
-- Por quê: em produção os 4 jobs chamavam Edge Functions cron-* com
-- `'Bearer ' || current_setting('app.cron_secret', true)`. Esse setting não
-- existe em nenhum lugar do banco → o cabeçalho ia vazio → 401 todo dia
-- (o pg_cron mostra "succeeded" porque só enfileira o pedido no pg_net).
--
-- Horários (UTC, o pg_cron roda em UTC) — iguais aos de antes:
--   bion-fechar-repasses    30 2 * * *   (23:30 em SP)  GET /api/cron/fechar-repasses
--   bion-descarte-retencao  0 6 * * *    (03:00 em SP)  GET /api/cron/descarte-retencao
--   bion-lgpd-pendencias    0 7 * * *    (04:00 em SP)  GET /api/cron/lgpd-pendencias
--   bion-reembolsos-stripe  0 8 * * *    (05:00 em SP)  GET /api/cron/reembolsos-stripe
-- É net.http_get (não http_post) porque as rotas de fechar-repasses,
-- descarte-retencao e lgpd-pendencias só exportam GET (POST daria 405).
--
-- A URL base vem do Vault (bion_toque_url, a mesma usada pelo espera-medico):
-- troca o final /api/cron/toque pelo da rota. Sem o segredo ou sem esse
-- formato, a URL é nula e o http_post/http_get falha — nada quebra.
--
-- PRÉ-REQUISITOS (já feitos em 08/12/2026): bion_cron_secret == CRON_SECRET
-- da Vercel (Production).
--
-- Ligar um por vez (ver recomendação no PR): este arquivo reagenda os 4.
-- Para ligar só alguns, apague os blocos dos outros ANTES de aplicar, ou
-- aplique e logo depois rode `select cron.unschedule('<job>')` nos demais.
--
-- Rollback: supabase/rollback/20261208b_pg_cron_diarios_vault.down.sql
-- Idempotente: desagenda cada job se existir e agenda de novo. Sem BEGIN/COMMIT.
-- Não cria extensões nem faz grant.
-- =====================================================================

do $$
begin
  if exists (select 1 from cron.job where jobname = 'bion-fechar-repasses') then
    perform cron.unschedule('bion-fechar-repasses');
  end if;
  if exists (select 1 from cron.job where jobname = 'bion-descarte-retencao') then
    perform cron.unschedule('bion-descarte-retencao');
  end if;
  if exists (select 1 from cron.job where jobname = 'bion-lgpd-pendencias') then
    perform cron.unschedule('bion-lgpd-pendencias');
  end if;
  if exists (select 1 from cron.job where jobname = 'bion-reembolsos-stripe') then
    perform cron.unschedule('bion-reembolsos-stripe');
  end if;
end
$$;

select cron.schedule(
  'bion-fechar-repasses',
  '30 2 * * *',
  $job$
  select net.http_get(
    url := (
      select case
        when decrypted_secret like '%/api/cron/toque'
          then left(decrypted_secret, length(decrypted_secret) - length('/api/cron/toque')) || '/api/cron/fechar-repasses'
        else null
      end
      from vault.decrypted_secrets where name = 'bion_toque_url'
    ),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bion_cron_secret')
    ),
    timeout_milliseconds := 60000
  )
  $job$
);

select cron.schedule(
  'bion-descarte-retencao',
  '0 6 * * *',
  $job$
  select net.http_get(
    url := (
      select case
        when decrypted_secret like '%/api/cron/toque'
          then left(decrypted_secret, length(decrypted_secret) - length('/api/cron/toque')) || '/api/cron/descarte-retencao'
        else null
      end
      from vault.decrypted_secrets where name = 'bion_toque_url'
    ),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bion_cron_secret')
    ),
    timeout_milliseconds := 300000
  )
  $job$
);

select cron.schedule(
  'bion-lgpd-pendencias',
  '0 7 * * *',
  $job$
  select net.http_get(
    url := (
      select case
        when decrypted_secret like '%/api/cron/toque'
          then left(decrypted_secret, length(decrypted_secret) - length('/api/cron/toque')) || '/api/cron/lgpd-pendencias'
        else null
      end
      from vault.decrypted_secrets where name = 'bion_toque_url'
    ),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bion_cron_secret')
    ),
    timeout_milliseconds := 300000
  )
  $job$
);

select cron.schedule(
  'bion-reembolsos-stripe',
  '0 8 * * *',
  $job$
  select net.http_get(
    url := (
      select case
        when decrypted_secret like '%/api/cron/toque'
          then left(decrypted_secret, length(decrypted_secret) - length('/api/cron/toque')) || '/api/cron/reembolsos-stripe'
        else null
      end
      from vault.decrypted_secrets where name = 'bion_toque_url'
    ),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bion_cron_secret')
    ),
    timeout_milliseconds := 60000
  )
  $job$
);
