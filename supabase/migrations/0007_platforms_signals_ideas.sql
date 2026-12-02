-- =====================================================================
-- TRACKLY — Migration 0007
--  * Niches classées sur le NOM du jeu (Roblox) — fini Brookhaven dans 7 niches
--  * Signaux séparés Roblox / Steam, hausse confirmée sur 3 relevés horaires
--  * Track record (jeux repérés tôt), croissance des avis Steam sur 7 j
--  * Idea Checker basé sur le nom des jeux, une plateforme à la fois
--  * Suppression du TikTok Radar
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Taxonomie : mots-clés plus précis (les mots trop génériques sont retirés)
-- ---------------------------------------------------------------------
update public.niches set keywords = k.kw from (values
 ('tower-defense', array['tower defense','td','defense','defenders']),
 ('anime',         array['anime','one piece','naruto','jjk','demon slayer','jujutsu','bleach','dragon ball']),
 ('simulator',     array['simulator']),
 ('tycoon',        array['tycoon']),
 ('obby',          array['obby','parkour','tower of hell','escape','difficulty chart']),
 ('horror',        array['horror','scary','backrooms','doors','piggy','nightmare','haunted']),
 ('survival',      array['survival','survive','99 nights','zombie','zombies']),
 ('roleplay',      array['roleplay','rp','brookhaven','bloxburg','life']),
 ('fishing',       array['fishing','fish','fisch','angler']),
 ('farming',       array['farm','farming','garden','grow a']),
 ('pets',          array['pet','pets','adopt me','egg','eggs','hatch']),
 ('fighting',      array['fight','fighting','battlegrounds','pvp','boxing','combat','brawl']),
 ('shooter',       array['shooter','fps','gun','guns','sniper','rivals','arsenal','shoot']),
 ('racing',        array['racing','race','driving','car','cars','drift','kart']),
 ('heist',         array['steal','heist','rob','robbery','thief','jailbreak']),
 ('ragdoll',       array['ragdoll','physics','destruction']),
 ('fashion',       array['dress','fashion','outfit','runway']),
 ('restaurant',    array['restaurant','cafe','cook','cooking','pizza','ramen','boba','bakery','burger']),
 ('idle',          array['idle','incremental','clicker','afk']),
 ('party',         array['minigame','minigames','party','guess','trivia']),
 ('rpg',           array['rpg','dungeon','quest','roguelike','roguelite']),
 ('sandbox',       array['sandbox','build a','building']),
 ('sports',        array['soccer','football','basketball','sports','volleyball','tennis','golf']),
 ('strategy',      array['strategy','rts','4x','grand strategy']),
 ('cozy',          array['cozy','wholesome','relaxing'])
) as k(slug, kw) where public.niches.slug = k.slug;

-- Classement : Roblox = nom uniquement (les descriptions Roblox sont bourrées de mots-clés).
-- Steam = nom ou genres officiels (les noms Steam décrivent rarement le genre).
create or replace function private.classify_niches()
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.game_niches where method = 'keyword';
  insert into public.game_niches (game_id, niche_id, confidence, method)
  select g.id, ni.id,
         case when exists (select 1 from unnest(ni.keywords) k where lower(g.name) ~ ('\m' || k || '\M')) then 0.90 else 0.60 end,
         'keyword'
    from public.games g
    join public.niches ni on exists (
      select 1 from unnest(ni.keywords) k
       where lower(regexp_replace(g.name, '[^[:alnum:] ]', ' ', 'g')) ~ ('\m' || k || '\M')
          or (g.platform = 'steam' and lower(coalesce(g.genre, '')) ~ ('\m' || k || '\M')))
  on conflict (game_id, niche_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 2. Croissance des avis Steam sur 7 jours
-- ---------------------------------------------------------------------
alter table public.game_metrics add column if not exists reviews_7d_ago int;
alter table public.game_metrics add column if not exists reviews_growth_7d numeric;

create or replace function private.refresh_review_growth()
returns void language sql security definer set search_path = '' as $$
  update public.game_metrics m set
    reviews_7d_ago = x.r7,
    reviews_growth_7d = case when x.r7 > 0 and m.reviews_total is not null then (m.reviews_total - x.r7)::numeric / x.r7 end
  from (
    select g.id, (select s.reviews_total from public.game_snapshots s where s.game_id = g.id and s.reviews_total is not null
                    and s.captured_at <= now() - interval '7 days' and s.captured_at >= now() - interval '9 days'
                  order by s.captured_at desc limit 1) r7
      from public.games g where g.platform = 'steam'
  ) x where x.id = m.game_id
$$;

-- ---------------------------------------------------------------------
-- 3. Track record : jeux repérés tôt
-- ---------------------------------------------------------------------
create table if not exists public.game_flags (
  game_id         uuid primary key references public.games(id) on delete cascade,
  platform        public.platform not null,
  flagged_at      timestamptz not null default now(),
  status_at_flag  public.signal_status not null,
  players_at_flag int
);
alter table public.game_flags enable row level security;
grant select on public.game_flags to authenticated;
drop policy if exists market_read on public.game_flags;
create policy market_read on public.game_flags for select to authenticated using (private.has_plan('pro'));

-- ---------------------------------------------------------------------
-- 4. Signaux séparés Roblox / Steam
-- ---------------------------------------------------------------------
create or replace function private.compute_signals()
returns int language plpgsql security definer set search_path = '' as $$
declare n int; ts timestamptz := now();
begin
  perform private.refresh_review_growth();
  with market as (
    select platform, percentile_cont(0.5) within group (order by growth_24h) med24
      from public.game_metrics where coalesce(players_now, 0) >= 50 group by platform
  ), hourly as (
    select s.game_id, date_trunc('hour', s.captured_at) h, max(s.players) p
      from public.game_snapshots s
     where s.captured_at > now() - interval '5 hours' and s.players is not null
     group by 1, 2
  ), seq as (
    select game_id, (array_agg(p order by h desc))[1:4] ps, count(*) n from hourly group by game_id
  ), c as (
    select m.*, g.platform plat,
           extract(day from now() - coalesce(g.source_created_at, g.release_date::timestamptz, g.first_seen_at)) age_days,
           m.growth_24h - coalesce(mk.med24, 0)::numeric rel24,
           coalesce(q.n, 0) n, q.ps,
           (coalesce(q.n, 0) >= 4 and q.ps[1] > q.ps[2] and q.ps[2] > q.ps[3] and q.ps[3] > q.ps[4]) confirmed,
           case when coalesce(q.n, 0) >= 4 and q.ps[4] > 0 then (q.ps[1] - q.ps[4])::numeric / q.ps[4] end g3h
      from public.game_metrics m join public.games g on g.id = m.game_id
      left join market mk on mk.platform = m.platform
      left join seq q on q.game_id = m.game_id
     where coalesce(m.players_now, 0) >= 50 and m.snapshot_count >= 4
  ), s as (
    select c.*,
      case
        when plat = 'roblox' and players_now between 1000 and 200000 and confirmed and coalesce(rel24, g3h * 4) >= 0.5 then 'breakout'
        when plat = 'roblox' and players_now between 1000 and 200000 and confirmed then 'rising'
        when plat = 'roblox' and players_now between 100 and 200000 and (g3h >= 0.05 or rel24 >= 0.10 or (age_days < 60 and coalesce(growth_24h, g3h) > 0)) then 'watching'
        when plat = 'steam' and ((reviews_growth_7d >= 1.0 and reviews_7d_ago >= 10) or (confirmed and coalesce(rel24, g3h * 4) >= 0.5 and players_now >= 500)) then 'breakout'
        when plat = 'steam' and ((confirmed and players_now >= 200) or rel24 >= 0.25) then 'rising'
        when plat = 'steam' and ((age_days < 90 and coalesce(growth_24h, g3h) > 0) or rel24 >= 0.10) then 'watching'
      end status,
      least(100, greatest(0,
          35 * ln(1 + greatest(coalesce(rel24, 0), 0) * 4)
        + 30 * ln(1 + greatest(coalesce(g3h, 0), 0) * 6)
        + case when confirmed then 10 else 0 end
        + case when age_days < 30 then 20 when age_days < 60 then 12 when age_days < 365 then 4 else 0 end
        + case when players_now >= 100000 then -15 when players_now >= 20000 then -5 else 0 end
        + least(5, snapshot_count / 24.0)
      )) score
    from c
  ), ins as (
    insert into public.game_signals (game_id, computed_at, status, score, growth_24h, growth_3d, growth_7d,
                                     data_points, history_hours, explanation)
    select game_id, ts, status::public.signal_status, round(score::numeric, 2), growth_24h, growth_3d, growth_7d,
           snapshot_count, history_hours,
           jsonb_build_object('confirmed_rise', confirmed, 'last_hourly_players', to_jsonb(ps), 'growth_3h', round(g3h, 4),
                              'relative_24h', round(rel24, 4), 'age_days', age_days, 'players_now', players_now,
                              'reviews_growth_7d', round(reviews_growth_7d, 4),
                              'reliability', case when history_hours >= 168 then 'A' when history_hours >= 72 then 'B'
                                                  when history_hours >= 24 then 'C' else 'D' end)
      from s where status is not null
    returning game_id, status, (explanation->>'players_now')::int players
  )
  insert into public.game_flags (game_id, platform, flagged_at, status_at_flag, players_at_flag)
  select ins.game_id, g.platform, ts, ins.status, ins.players
    from ins join public.games g on g.id = ins.game_id
   where ins.status in ('breakout', 'rising')
  on conflict (game_id) do nothing;
  select count(*) into n from public.game_signals where computed_at = ts;
  delete from public.game_signals where computed_at < now() - interval '30 days';
  return n;
end $$;
revoke all on function private.compute_signals(), private.refresh_review_growth() from public, authenticated;

-- ---------------------------------------------------------------------
-- 5. Idea Checker : correspondance sur le NOM, une plateforme à la fois
--    p_groups = [["steal","heist","rob"],["car","cars","vehicle"]] : chaque groupe = un mot de l'idée + synonymes
--    Un jeu est un concurrent s'il correspond à au moins p_min groupes.
-- ---------------------------------------------------------------------
drop function if exists public.run_idea_check(text, text[], public.platform[]);
drop function if exists public.analyze_idea(text[], public.platform[]);

create or replace function public.analyze_idea(p_groups jsonb, p_min int, p_platform public.platform)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare ids uuid[]; closest jsonb; ng int;
begin
  if not private.has_plan('pro') then raise exception 'PLAN_REQUIRED'; end if;
  if jsonb_typeof(p_groups) <> 'array' then raise exception 'BAD_TERMS'; end if;
  ng := jsonb_array_length(p_groups);
  if ng < 1 or ng > 6 or p_min < 1 or p_min > ng then raise exception 'BAD_TERMS'; end if;
  if exists (select 1 from jsonb_array_elements(p_groups) gr, jsonb_array_elements_text(gr) t
              where t !~ '^[a-z0-9]+( [a-z0-9]+){0,3}$' or length(t) > 40) then raise exception 'BAD_TERMS'; end if;

  with grp as (
    select ord, array(select jsonb_array_elements_text(value)) terms from jsonb_array_elements(p_groups) with ordinality as e(value, ord)
  ), scored as (
    select g.id, g.name, count(*) hits,
           bool_or(lower(regexp_replace(g.name, '[^[:alnum:] ]', ' ', 'g')) ~ ('\m' || grp.terms[1] || '\M')) main_word
      from public.games g cross join grp
     where g.platform = p_platform
       and exists (select 1 from unnest(grp.terms) t where lower(regexp_replace(g.name, '[^[:alnum:] ]', ' ', 'g')) ~ ('\m' || t || '\M'))
     group by g.id, g.name
  ), comp as (
    select s.*, m.players_now from scored s left join public.game_metrics m on m.game_id = s.id where s.hits >= p_min
  )
  select array_agg(id),
         coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'players', players_now, 'match', round(hits::numeric / ng, 2))
                  order by hits desc, players_now desc nulls last) filter (where true), '[]'::jsonb)
    into ids, closest from (select * from comp order by hits desc, players_now desc nulls last limit 300) x;

  return coalesce(private.analyze_set(coalesce(ids, '{}')), jsonb_build_object('total_games', 0, 'competitors', 0))
      || jsonb_build_object('platform', p_platform, 'groups', p_groups, 'min_match', p_min,
                            'closest', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(closest) e limit 15) z));
end $$;
revoke all on function public.analyze_idea(jsonb, int, public.platform) from public, anon;
grant execute on function public.analyze_idea(jsonb, int, public.platform) to authenticated;

create or replace function public.run_idea_check(p_query text, p_groups jsonb, p_min int, p_platform public.platform)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); plan public.plan_tier; lim int; ws uuid; res jsonb; new_id uuid;
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  plan := private.active_plan(uid);
  if plan is null then raise exception 'PLAN_REQUIRED'; end if;
  if char_length(coalesce(p_query, '')) not between 3 and 120 then raise exception 'BAD_QUERY'; end if;
  lim := case plan when 'pro' then 20 else 10000 end;
  if not private.consume_quota(uid, 'idea_check', interval '1 day', lim) then raise exception 'QUOTA_EXCEEDED'; end if;
  select id into ws from public.workspaces where kind = 'personal' and owner_user_id = uid;
  res := public.analyze_idea(p_groups, p_min, p_platform);
  insert into public.idea_checks (workspace_id, created_by, query, platforms, verdict, result)
  values (ws, uid, p_query, array[p_platform], (res->'verdict'->>'verdict')::public.market_status, res)
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.run_idea_check(text, jsonb, int, public.platform) from public, anon;
grant execute on function public.run_idea_check(text, jsonb, int, public.platform) to authenticated;

-- ---------------------------------------------------------------------
-- 6. Suppression du TikTok Radar
-- ---------------------------------------------------------------------
drop function if exists public.add_tiktok_video(text, text, uuid, bigint);
drop table if exists public.tiktok_video_snapshots;
drop table if exists public.tiktok_videos;

-- ---------------------------------------------------------------------
-- 7. Recalcul immédiat (classement + signaux) — no-op sur une base vide
-- ---------------------------------------------------------------------
select private.classify_niches();
