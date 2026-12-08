-- Rollback de 20261208b_pg_cron_diarios_vault.sql.
-- Restaura os 4 jobs diários EXATAMENTE como estavam em 07/12/2026 (chamando as
-- Edge Functions cron-* com current_setting('app.cron_secret'), que não existe →
-- continuam dando 401). Para apenas PARAR os jobs, use em vez disto:
--   select cron.unschedule('bion-fechar-repasses'); select cron.unschedule('bion-descarte-retencao');
--   select cron.unschedule('bion-lgpd-pendencias'); select cron.unschedule('bion-reembolsos-stripe');
-- Não toca no Vault nem nos jobs bion-toque / bion-lembretes / bion-espera-medico.

select cron.unschedule('bion-fechar-repasses') where exists (select 1 from cron.job where jobname = 'bion-fechar-repasses');
select cron.schedule('bion-fechar-repasses', '30 2 * * *', $cmd$SELECT net.http_post(url := 'https://tnygegihboiyptrnmaqt.supabase.co/functions/v1/cron-fechar-repasses', headers := jsonb_build_object('Authorization', 'Bearer ' || current_setting('app.cron_secret', true)), timeout_milliseconds := 60000)$cmd$);

select cron.unschedule('bion-descarte-retencao') where exists (select 1 from cron.job where jobname = 'bion-descarte-retencao');
select cron.schedule('bion-descarte-retencao', '0 6 * * *', $cmd$SELECT net.http_post(url := 'https://tnygegihboiyptrnmaqt.supabase.co/functions/v1/cron-descarte-retencao', headers := jsonb_build_object('Authorization', 'Bearer ' || current_setting('app.cron_secret', true)), timeout_milliseconds := 60000)$cmd$);

select cron.unschedule('bion-lgpd-pendencias') where exists (select 1 from cron.job where jobname = 'bion-lgpd-pendencias');
select cron.schedule('bion-lgpd-pendencias', '0 7 * * *', $cmd$SELECT net.http_post(url := 'https://tnygegihboiyptrnmaqt.supabase.co/functions/v1/cron-lgpd-pendencias', headers := jsonb_build_object('Authorization', 'Bearer ' || current_setting('app.cron_secret', true)), timeout_milliseconds := 60000)$cmd$);

select cron.unschedule('bion-reembolsos-stripe') where exists (select 1 from cron.job where jobname = 'bion-reembolsos-stripe');
select cron.schedule('bion-reembolsos-stripe', '0 8 * * *', $cmd$SELECT net.http_post(url := 'https://tnygegihboiyptrnmaqt.supabase.co/functions/v1/cron-reembolsos-stripe', headers := jsonb_build_object('Authorization', 'Bearer ' || current_setting('app.cron_secret', true)), timeout_milliseconds := 60000)$cmd$);
