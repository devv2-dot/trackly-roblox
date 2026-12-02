-- =====================================================================
-- TRACKLY — Migration 0005 : collecte planifiée dans Supabase
-- (pg_cron + pg_net + Edge Function "collect", voir supabase/functions/collect)
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Jeton aléatoire partagé entre la tâche planifiée et l'Edge Function (stocké chiffré dans Vault).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'trackly_collect_token', 'Jeton de la fonction de collecte')
 where not exists (select 1 from vault.secrets where name = 'trackly_collect_token');

create or replace function public.check_collect_token(p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'trackly_collect_token' and decrypted_secret = p_token)
$$;
revoke all on function public.check_collect_token(text) from public, anon, authenticated;
grant execute on function public.check_collect_token(text) to service_role;

-- Collecte toutes les 30 minutes. Remplacer <PROJECT_REF> par l'identifiant du projet.
-- select cron.schedule('trackly-collect', '*/30 * * * *', $$
--   select net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/collect',
--     headers := jsonb_build_object('Content-Type', 'application/json',
--       'x-collect-token', (select decrypted_secret from vault.decrypted_secrets where name = 'trackly_collect_token')),
--     body := '{}'::jsonb, timeout_milliseconds := 150000);
-- $$);
