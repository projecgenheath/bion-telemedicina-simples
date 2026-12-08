-- Rollback de 20261208d_preferencia_usuario.sql.
-- Apaga a tabela de preferências da conta. O app volta a usar só o que está
-- em cada aparelho (o localStorage continua sendo gravado como cópia local).
-- ⚠️ Perde as preferências que só existem na nuvem (tema, densidade, tour e
-- parâmetros da grade da agenda). Faça backup antes:
--   SELECT * FROM public."PreferenciaUsuario";
DROP TABLE IF EXISTS public."PreferenciaUsuario";
