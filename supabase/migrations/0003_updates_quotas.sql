-- =====================================================================
-- TRACKLY — Migration 0003 : suivi des mises à jour, quotas, TikTok
-- =====================================================================

-- Update Tracker : une ligne chaque fois que la date de MAJ d'un jeu change.
create table public.game_updates (
  id           bigint generated always as identity primary key,
  game_id      uuid not null references public.games(id) on delete cascade,
  updated_at_source timestamptz not null,
  detected_at  timestamptz not null default now(),
  players_at_update int,
  unique (game_id, updated_at_source)
);
create index on public.game_updates (game_id, updated_at_source desc);
alter table public.game_updates enable row level security;
grant select on public.game_updates to authenticated;
create policy market_read on public.game_updates for select to authenticated using (private.has_plan('pro'));

-- TikTok : qui a ajouté la vidéo, et à quel jeu
alter table public.tiktok_videos add column added_by uuid references auth.users(id) on delete set null;
alter table public.tiktok_video_snapshots add column source text not null default 'manual';

-- Quotas : incrémente et vérifie en une seule opération atomique (serveur uniquement).
create or replace function private.consume_quota(p_user uuid, p_bucket text, p_window interval, p_limit int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / extract(epoch from p_window)) * extract(epoch from p_window));
        c int;
begin
  insert into public.usage_counters (user_id, bucket, window_start, count) values (p_user, p_bucket, w, 1)
  on conflict (user_id, bucket, window_start) do update set count = public.usage_counters.count + 1
  returning count into c;
  delete from public.usage_counters where window_start < now() - interval '2 days' and user_id = p_user;
  return c <= p_limit;
end $$;
revoke all on function private.consume_quota(uuid, text, interval, int) from public, authenticated;
grant execute on function private.consume_quota(uuid, text, interval, int) to service_role;

-- Exposée au rôle service uniquement via l'API (le schéma private n'est pas exposé)
create or replace function public.consume_quota(p_user uuid, p_bucket text, p_window_seconds int, p_limit int)
returns boolean language sql security definer set search_path = '' as $$
  select private.consume_quota(p_user, p_bucket, make_interval(secs => p_window_seconds), p_limit)
$$;
revoke all on function public.consume_quota(uuid, text, int, int) from public, anon, authenticated;
grant execute on function public.consume_quota(uuid, text, int, int) to service_role;

-- Planification de l'appel depuis le serveur web (service_role) — after_collect via API
create or replace function public.run_after_collect()
returns jsonb language sql security definer set search_path = '' as $$ select private.after_collect() $$;
revoke all on function public.run_after_collect() from public, anon, authenticated;
grant execute on function public.run_after_collect() to service_role;

-- ---------------------------------------------------------------------
-- Rôle serveur (service_role / clé secrète) : utilisé uniquement côté serveur.
-- Supabase l'accorde par défaut ; on le rend explicite pour ne dépendre d'aucun réglage.
-- ---------------------------------------------------------------------
grant usage on schema public, private to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
