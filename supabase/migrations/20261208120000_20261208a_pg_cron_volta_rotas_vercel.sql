-- =====================================================================
-- 20261208a_pg_cron_volta_rotas_vercel.sql — o toque da consulta, os
-- lembretes e a espera do médico voltam a chamar as rotas do app
-- (/api/cron/*) A CADA MINUTO, como dizem 20261019a, 20261020c e 20261104b.
--
-- ⚠️ NÃO APLICADA. SÓ APLICAR COM O OK DO ALISSON E DEPOIS DO BACKUP.
--
-- Por quê (diagnóstico de 07/12/2026, teste teste-videochamada-20261207):
--  * Em produção os jobs bion-toque / bion-lembretes / bion-espera-medico
--    estavam a cada 5 min chamando Edge Functions (cron-toque, cron-lembretes,
--    cron-espera-medico) que NÃO estão no repositório e divergem do app:
--      - todas respondem 401 (CRON_SECRET da função ≠ bion_cron_secret do Vault):
--        216 respostas 401 em 6 h no net._http_response, 0 linhas em ChamadaConsulta;
--      - cron-toque manda o Realtime para `notif:<id>`, mas o app ouve o canal
--        PRIVADO `notificacoes:user:<id>:<hmac>` (src/lib/server/usuario-canal.ts);
--      - cron-toque lê as chaves VAPID com supabase.from("vault.decrypted_secrets"),
--        que o PostgREST não expõe → nunca manda Web Push;
--      - o payload do toque não tem inicioEm/contraparte/url/titulo.
--  * As rotas do app (src/lib/server/toque.ts, lembretes-aviso.ts,
--    espera-medico) já fazem tudo certo: canal privado com HMAC, Web Push com a
--    VAPID da Vercel, status confirmada/em_espera/pendente_anamnese, idempotência.
--
-- PRÉ-REQUISITO (passo manual, com o ok do Alisson, NUNCA no repositório):
--   o segredo `bion_cron_secret` do Vault precisa ter o MESMO valor de
--   CRON_SECRET da Vercel (Production). Pelo SQL Editor:
--     select id from vault.secrets where name = 'bion_cron_secret';
--     select vault.update_secret('<id>', '<valor de CRON_SECRET da Vercel>');
--   `bion_toque_url` e `bion_lembretes_url` já existem e apontam para
--   https://bion-telemedicina-simples.vercel.app/api/cron/{toque,lembretes}.
--
-- Conferir depois (deve aparecer 200):
--   select status_code, count(*) from net._http_response
--    where created > now() - interval '10 minutes' group by 1;
--
-- As Edge Functions cron-* ficam paradas (nenhum job chama mais). Os jobs
-- diários (fechar-repasses, descarte-retencao, lgpd-pendencias,
-- reembolsos-stripe) NÃO são mexidos aqui: tocam em dinheiro/LGPD e pedem
-- decisão separada.
--
-- Idempotente: desagenda cada job se existir e agenda de novo. Sem BEGIN/COMMIT.
-- Não cria extensões nem faz grant (repetir deu 'ERROR 2BP01' em produção).
-- Para voltar: reagendar os jobs com os comandos antigos (cron.job em 07/12/2026).
-- =====================================================================

do $$
begin
  if exists (select 1 from cron.job where jobname = 'bion-toque') then
    perform cron.unschedule('bion-toque');
  end if;
  if exists (select 1 from cron.job where jobname = 'bion-lembretes') then
    perform cron.unschedule('bion-lembretes');
  end if;
  if exists (select 1 from cron.job where jobname = 'bion-espera-medico') then
    perform cron.unschedule('bion-espera-medico');
  end if;
end
$$;

select cron.schedule(
  'bion-toque',
  '* * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'bion_toque_url'),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bion_cron_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  )
  $job$
);

select cron.schedule(
  'bion-lembretes',
  '* * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'bion_lembretes_url'),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bion_cron_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  )
  $job$
);

select cron.schedule(
  'bion-espera-medico',
  '* * * * *',
  $job$
  select net.http_post(
    url := (
      select case
        when decrypted_secret like '%/api/cron/toque'
          then left(decrypted_secret, length(decrypted_secret) - length('/api/cron/toque')) || '/api/cron/espera-medico'
        else null
      end
      from vault.decrypted_secrets where name = 'bion_toque_url'
    ),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'bion_cron_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  )
  $job$
);
