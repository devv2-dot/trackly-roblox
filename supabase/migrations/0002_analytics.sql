-- =====================================================================
-- TRACKLY — Migration 0002 : métriques, signaux, niches, verdicts, alertes
-- Tous les calculs se font dans la base, à partir des snapshots RÉELS.
-- Ces fonctions sont appelées par les collecteurs (service_role) uniquement.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Métriques agrégées par jeu (recalculées à chaque collecte)
-- ---------------------------------------------------------------------
create table public.game_metrics (
  game_id           uuid primary key references public.games(id) on delete cascade,
  platform          public.platform not null,
  players_now       int,
  players_24h_ago   int,
  players_3d_ago    int,
  players_7d_ago    int,
  growth_24h        numeric,      -- ratio : 0.25 = +25 %. NULL si historique insuffisant
  growth_3d         numeric,
  growth_7d         numeric,
  growth_since_first numeric,
  peak_players      int,
  peak_at           timestamptz,
  first_players     int,
  first_snapshot    timestamptz,
  last_snapshot     timestamptz,
  snapshot_count    int not null default 0,
  history_hours     numeric not null default 0,
  visits            bigint,
  favorites         bigint,
  likes             bigint,
  dislikes          bigint,
  reviews_total     int,
  reviews_positive  int,
  updated_at        timestamptz not null default now()
);
create index on public.game_metrics (platform, players_now desc nulls last);
create index on public.game_metrics (platform, growth_24h desc nulls last);
alter table public.game_metrics enable row level security;
grant select on public.game_metrics to authenticated;
create policy market_read on public.game_metrics for select to authenticated using (private.has_plan('pro'));

-- Notifications : suivi de l'envoi e-mail
alter table public.notifications add column email_status text check (email_status in ('pending','sent','failed','skipped'));
alter table public.notifications add column alert_rule_id uuid references public.alert_rules(id) on delete set null;

-- ---------------------------------------------------------------------
-- Fonction : plan de l'utilisateur courant (exposée à l'API)
-- ---------------------------------------------------------------------
create or replace function public.my_plan()
returns public.plan_tier language sql stable security definer set search_path = '' as $$
  select private.active_plan((select auth.uid()))
$$;
revoke all on function public.my_plan() from public, anon;
grant execute on function public.my_plan() to authenticated;

-- ---------------------------------------------------------------------
-- 1. Recalcul des métriques
-- ---------------------------------------------------------------------
create or replace function private.refresh_game_metrics()
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with last as (
    select distinct on (s.game_id) s.*
      from public.game_snapshots s
     order by s.game_id, s.captured_at desc
  ), agg as (
    select s.game_id, count(*) c, min(s.captured_at) first_at, max(s.captured_at) last_at, max(s.players) peak_players
      from public.game_snapshots s group by s.game_id
  ), base as (
    select g.id game_id, g.platform, l.players, l.captured_at, l.visits, l.favorites,
           -- dernières valeurs CONNUES (une métrique peut manquer sur un relevé : on ne la remplace jamais par 0)
           (select row_to_json(s) from (select s.likes, s.dislikes from public.game_snapshots s where s.game_id = g.id
              and s.likes is not null order by s.captured_at desc limit 1) s) votes,
           (select row_to_json(s) from (select s.reviews_total, s.reviews_positive from public.game_snapshots s where s.game_id = g.id
              and s.reviews_total is not null order by s.captured_at desc limit 1) s) reviews,
           a.c, a.first_at, a.last_at,
           -- valeur la plus proche AVANT l'horizon, tolérance 25 % de l'horizon
           (select s.players from public.game_snapshots s where s.game_id = g.id
              and s.captured_at <= l.captured_at - interval '24 hours'
              and s.captured_at >= l.captured_at - interval '30 hours'
              and s.players is not null order by s.captured_at desc limit 1) p24,
           (select s.players from public.game_snapshots s where s.game_id = g.id
              and s.captured_at <= l.captured_at - interval '3 days'
              and s.captured_at >= l.captured_at - interval '90 hours'
              and s.players is not null order by s.captured_at desc limit 1) p3d,
           (select s.players from public.game_snapshots s where s.game_id = g.id
              and s.captured_at <= l.captured_at - interval '7 days'
              and s.captured_at >= l.captured_at - interval '8 days 18 hours'
              and s.players is not null order by s.captured_at desc limit 1) p7d,
           (select s.players from public.game_snapshots s where s.game_id = g.id
              and s.players is not null order by s.captured_at asc limit 1) pfirst,
           a.peak_players,
           (select s.captured_at from public.game_snapshots s where s.game_id = g.id
              and s.players = a.peak_players order by s.captured_at desc limit 1) peak_at
      from public.games g join last l on l.game_id = g.id join agg a on a.game_id = g.id
  )
  insert into public.game_metrics as m (game_id, platform, players_now, players_24h_ago, players_3d_ago, players_7d_ago,
       growth_24h, growth_3d, growth_7d, growth_since_first, peak_players, peak_at, first_players, first_snapshot,
       last_snapshot, snapshot_count, history_hours, visits, favorites, likes, dislikes, reviews_total, reviews_positive, updated_at)
  select b.game_id, b.platform, b.players, b.p24, b.p3d, b.p7d,
         case when b.p24 > 0 and b.players is not null then (b.players - b.p24)::numeric / b.p24 end,
         case when b.p3d > 0 and b.players is not null then (b.players - b.p3d)::numeric / b.p3d end,
         case when b.p7d > 0 and b.players is not null then (b.players - b.p7d)::numeric / b.p7d end,
         case when b.pfirst > 0 and b.players is not null and b.c > 1 then (b.players - b.pfirst)::numeric / b.pfirst end,
         b.peak_players, b.peak_at, b.pfirst, b.first_at, b.last_at, b.c,
         round(extract(epoch from b.last_at - b.first_at)::numeric / 3600, 2),
         b.visits, b.favorites, (b.votes->>'likes')::bigint, (b.votes->>'dislikes')::bigint,
         (b.reviews->>'reviews_total')::int, (b.reviews->>'reviews_positive')::int, now()
    from base b
  on conflict (game_id) do update set
    players_now = excluded.players_now, players_24h_ago = excluded.players_24h_ago,
    players_3d_ago = excluded.players_3d_ago, players_7d_ago = excluded.players_7d_ago,
    growth_24h = excluded.growth_24h, growth_3d = excluded.growth_3d, growth_7d = excluded.growth_7d,
    growth_since_first = excluded.growth_since_first, peak_players = excluded.peak_players, peak_at = excluded.peak_at,
    first_players = excluded.first_players, first_snapshot = excluded.first_snapshot, last_snapshot = excluded.last_snapshot,
    snapshot_count = excluded.snapshot_count, history_hours = excluded.history_hours,
    visits = excluded.visits, favorites = excluded.favorites, likes = excluded.likes, dislikes = excluded.dislikes,
    reviews_total = excluded.reviews_total, reviews_positive = excluded.reviews_positive, updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 2. Verdict de marché (règles transparentes, partagées niches + Idea Checker)
-- ---------------------------------------------------------------------
create or replace function private.market_verdict(
  p_competitors int, p_leader_share numeric, p_growth_7d numeric,
  p_new_30d int, p_hhi numeric, p_leader_age_days numeric, p_young_in_top5 int
) returns jsonb language plpgsql immutable set search_path = '' as $$
declare v text; why text;
begin
  if p_competitors < 3 then
    v := 'open'; why := format('%s concurrent(s) actif(s) (< 3)', p_competitors);
  elsif p_leader_share >= 0.60 then
    v := 'dominated'; why := format('le n°1 capte %s %% des joueurs (≥ 60 %%)', round(p_leader_share * 100));
  elsif coalesce(p_growth_7d, 0) >= 0.20 and p_new_30d >= 3 then
    v := 'heating'; why := format('joueurs +%s %% sur 7 j et %s nouveaux jeux en 30 j', round(p_growth_7d * 100), p_new_30d);
  elsif p_competitors <= 10 and p_young_in_top5 >= 1 then
    v := 'forming'; why := format('%s concurrents, dont %s jeu(x) de moins de 60 j dans le top 5', p_competitors, p_young_in_top5);
  elsif p_competitors > 30 and coalesce(p_hhi, 1) < 0.15 then
    v := 'crowded'; why := format('%s concurrents et marché fragmenté (HHI %s)', p_competitors, round(p_hhi, 3));
  elsif coalesce(p_leader_age_days, 0) > 365 and abs(coalesce(p_growth_7d, 0)) <= 0.10 then
    v := 'established'; why := 'marché stable (±10 % sur 7 j) dominé par des jeux de plus d''un an';
  elsif p_competitors > 10 then
    v := 'crowded'; why := format('%s concurrents actifs', p_competitors);
  else
    v := 'forming'; why := format('%s concurrents, aucun leader écrasant', p_competitors);
  end if;
  return jsonb_build_object('verdict', v, 'reason', why, 'inputs', jsonb_build_object(
    'competitors', p_competitors, 'leader_share', p_leader_share, 'growth_7d', p_growth_7d,
    'new_games_30d', p_new_30d, 'hhi', p_hhi, 'leader_age_days', p_leader_age_days, 'young_in_top5', p_young_in_top5));
end $$;

-- Analyse d'un ensemble de jeux (utilisée par niches et Idea Checker)
create or replace function private.analyze_set(p_game_ids uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  with g as (
    select gm.*, ga.name, ga.thumbnail_url, ga.external_id, ga.platform as plat,
           coalesce(ga.source_created_at, ga.release_date::timestamptz, ga.first_seen_at) created,
           ga.first_seen_at
      from public.games ga join public.game_metrics gm on gm.game_id = ga.id
     where ga.id = any(p_game_ids)
  ), active as (select * from g where coalesce(players_now, 0) >= 50),
  tot as (select coalesce(sum(players_now), 0)::numeric t from active),
  ranked as (select a.*, row_number() over (order by players_now desc) rk from active a),
  stats as (
    select count(*)::int competitors,
           (select t from tot) total_players,
           case when (select t from tot) > 0 then max(players_now) / (select t from tot) end leader_share,
           case when (select t from tot) > 0 then sum(power(players_now / (select t from tot), 2)) end hhi,
           case when sum(players_7d_ago) filter (where players_7d_ago is not null) > 0
                then (sum(players_now) filter (where players_7d_ago is not null)
                      - sum(players_7d_ago) filter (where players_7d_ago is not null))::numeric
                     / sum(players_7d_ago) filter (where players_7d_ago is not null) end growth_7d,
           (select count(*) from g where created > now() - interval '30 days')::int new_30d,
           (select extract(day from now() - created) from ranked where rk = 1) leader_age,
           (select count(*) from ranked where rk <= 5 and created > now() - interval '60 days')::int young_top5
      from active
  )
  select jsonb_build_object(
    'total_games', (select count(*) from g),
    'competitors', s.competitors,
    'total_players', s.total_players,
    'verdict', private.market_verdict(s.competitors, coalesce(s.leader_share, 0), s.growth_7d, s.new_30d, s.hhi, s.leader_age, s.young_top5),
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', game_id, 'name', name, 'platform', plat,
        'thumbnail_url', thumbnail_url, 'players', players_now, 'growth_7d', growth_7d,
        'share', case when s.total_players > 0 then players_now / s.total_players end) order by players_now desc)
        from (select * from ranked where rk <= 10) r), '[]'::jsonb),
    'newest', coalesce((select jsonb_agg(jsonb_build_object('id', game_id, 'name', name, 'platform', plat,
        'players', players_now, 'created', created) order by created desc)
        from (select * from g where created > now() - interval '60 days' order by created desc limit 10) n), '[]'::jsonb),
    'computed_at', now()
  ) from stats s
  where (select auth.uid()) is null or private.has_plan('pro')
$$;

-- ---------------------------------------------------------------------
-- 3. Niches : classification par mots-clés + snapshots
-- ---------------------------------------------------------------------
create or replace function private.classify_niches()
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.game_niches (game_id, niche_id, confidence, method)
  select g.id, ni.id,
         least(1, 0.5 + 0.25 * (select count(*) from unnest(ni.keywords) k
                                 where lower(g.name) ~ ('\m' || k || '\M')))::numeric(3,2),
         'keyword'
    from public.games g
    join public.niches ni on exists (
      select 1 from unnest(ni.keywords) k
       where lower(g.name) ~ ('\m' || k || '\M')
          or lower(coalesce(g.genre, '')) ~ ('\m' || k || '\M')
          or lower(left(coalesce(g.description, ''), 600)) ~ ('\m' || k || '\M'))
  on conflict (game_id, niche_id) do update set confidence = excluded.confidence
   where public.game_niches.method = 'keyword';
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function private.compute_niche_snapshots()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; res jsonb; n int := 0; ts timestamptz := date_trunc('hour', now());
begin
  for r in select ni.id, p.platform from public.niches ni
             cross join (values ('roblox'::public.platform), ('steam'::public.platform)) p(platform) loop
    res := private.analyze_set(array(
      select gn.game_id from public.game_niches gn join public.games g on g.id = gn.game_id
       where gn.niche_id = r.id and g.platform = r.platform));
    if (res->>'total_games')::int = 0 then continue; end if;
    insert into public.niche_snapshots (niche_id, platform, captured_at, game_count, total_players,
         leader_share, hhi, new_games_7d, growth_7d, status, rule_trace)
    values (r.id, r.platform, ts, (res->>'total_games')::int, (res->>'total_players')::numeric,
         (res->'verdict'->'inputs'->>'leader_share')::numeric, (res->'verdict'->'inputs'->>'hhi')::numeric,
         (select count(*) from public.game_niches gn join public.games g on g.id = gn.game_id
           where gn.niche_id = r.id and g.platform = r.platform
             and coalesce(g.source_created_at, g.release_date::timestamptz, g.first_seen_at) > now() - interval '7 days'),
         (res->'verdict'->'inputs'->>'growth_7d')::numeric,
         (res->'verdict'->>'verdict')::public.market_status,
         res)
    on conflict (niche_id, platform, captured_at) do update set
      game_count = excluded.game_count, total_players = excluded.total_players, leader_share = excluded.leader_share,
      hhi = excluded.hhi, new_games_7d = excluded.new_games_7d, growth_7d = excluded.growth_7d,
      status = excluded.status, rule_trace = excluded.rule_trace;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 4. Signaux jeux : Breakout / Rising / Watching
-- ---------------------------------------------------------------------
create or replace function private.compute_signals()
returns int language plpgsql security definer set search_path = '' as $$
declare n int; ts timestamptz := now();
begin
  with market as (
    select platform,
           percentile_cont(0.5) within group (order by growth_24h) med24,
           percentile_cont(0.5) within group (order by growth_3d)  med3d
      from public.game_metrics where coalesce(players_now, 0) >= 50 group by platform
  ), c as (
    select m.*, g.name,
           extract(day from now() - coalesce(g.source_created_at, g.release_date::timestamptz, g.first_seen_at)) age_days,
           m.growth_24h - coalesce(mk.med24, 0)::numeric rel24,
           m.growth_3d  - coalesce(mk.med3d, 0)::numeric rel3d,
           mk.med24::numeric med24
      from public.game_metrics m join public.games g on g.id = m.game_id
      left join market mk on mk.platform = m.platform
     where m.snapshot_count >= 6 and m.history_hours >= 12 and coalesce(m.players_now, 0) >= 50
       and m.growth_24h is not null
  ), s as (
    select c.*,
      case
        when rel24 >= 0.5 and coalesce(rel3d, growth_since_first) >= 1.0 and players_now >= 500 then 'breakout'
        when (rel3d >= 0.25 or (rel3d is null and rel24 >= 0.25)) and players_now >= 100 then 'rising'
        when rel24 >= 0.10 or (age_days < 60 and growth_24h > 0) then 'watching'
      end status,
      least(100, greatest(0,
          40 * ln(1 + greatest(rel24, 0) * 4)
        + 25 * ln(1 + greatest(coalesce(rel3d, 0), 0) * 2)
        + case when age_days < 30 then 20 when age_days < 60 then 12 when age_days < 365 then 4 else 0 end
        + case when players_now >= 100000 then -15 when players_now >= 20000 then -5 else 0 end
        + least(10, snapshot_count / 12.0)
      )) score
    from c
  )
  insert into public.game_signals (game_id, computed_at, status, score, growth_24h, growth_3d, growth_7d,
                                   data_points, history_hours, explanation)
  select game_id, ts, status::public.signal_status, round(score::numeric, 2), growth_24h, growth_3d, growth_7d,
         snapshot_count, history_hours,
         jsonb_build_object('relative_24h', round(rel24, 4), 'relative_3d', round(rel3d, 4),
                            'market_median_24h', round(med24::numeric, 4), 'age_days', age_days,
                            'players_now', players_now,
                            'reliability', case when history_hours >= 72 then 'bonne'
                                                when history_hours >= 24 then 'moyenne' else 'faible' end)
    from s where status is not null;
  get diagnostics n = row_count;
  -- garde 30 jours de signaux
  delete from public.game_signals where computed_at < now() - interval '30 days';
  return n;
end $$;

-- Derniers signaux (1 par jeu) — lisible par les abonnés via la RLS de game_signals
create view public.latest_signals with (security_invoker = true) as
select distinct on (gs.game_id) gs.*
  from public.game_signals gs
 where gs.computed_at > now() - interval '6 hours'
 order by gs.game_id, gs.computed_at desc;
grant select on public.latest_signals to authenticated;

create view public.latest_niche_snapshots with (security_invoker = true) as
select distinct on (ns.niche_id, ns.platform) ns.*
  from public.niche_snapshots ns
 order by ns.niche_id, ns.platform, ns.captured_at desc;
grant select on public.latest_niche_snapshots to authenticated;

-- ---------------------------------------------------------------------
-- 5. Alertes
-- ---------------------------------------------------------------------
create or replace function private.evaluate_alerts()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; fire boolean; msg text; link text; n int := 0; v numeric;
begin
  for r in select a.*, g.name game_name, m.players_now, m.growth_24h, ni.name niche_name, ni.slug
             from public.alert_rules a
             left join public.games g on g.id = a.game_id
             left join public.game_metrics m on m.game_id = a.game_id
             left join public.niches ni on ni.id = a.niche_id
            where a.enabled and (a.last_fired_at is null or a.last_fired_at < now() - interval '12 hours')
              and private.active_plan(a.user_id) in ('max', 'studio') loop
    fire := false;
    link := case when r.game_id is not null then '/games/' || r.game_id else '/explorer/niche/' || r.slug end;
    if r.kind = 'players_above' and r.players_now >= r.threshold then
      fire := true; msg := format('%s a dépassé %s joueurs (%s actuellement).', r.game_name, r.threshold, r.players_now);
    elsif r.kind = 'players_below' and r.players_now is not null and r.players_now <= r.threshold then
      fire := true; msg := format('%s est passé sous %s joueurs (%s actuellement).', r.game_name, r.threshold, r.players_now);
    elsif r.kind = 'growth_above' and r.growth_24h * 100 >= r.threshold then
      fire := true; msg := format('%s : +%s %% de joueurs en 24 h.', r.game_name, round(r.growth_24h * 100));
    elsif r.kind = 'drop_above' and -r.growth_24h * 100 >= r.threshold then
      fire := true; msg := format('%s : %s %% de joueurs en 24 h.', r.game_name, round(r.growth_24h * 100));
    elsif r.kind = 'niche_accelerating' then
      select max(growth_7d) into v from public.latest_niche_snapshots where niche_id = r.niche_id;
      if v * 100 >= r.threshold then
        fire := true; msg := format('La niche %s accélère : +%s %% sur 7 j.', r.niche_name, round(v * 100));
      end if;
    elsif r.kind = 'new_competitor' then
      select count(*) into v from public.game_niches gn join public.games g on g.id = gn.game_id
       where gn.niche_id = r.niche_id and g.first_seen_at > coalesce(r.last_fired_at, r.created_at);
      if v >= greatest(r.threshold, 1) then
        fire := true; msg := format('%s nouveau(x) jeu(x) détecté(s) dans la niche %s.', v, r.niche_name);
      end if;
    end if;
    if fire then
      insert into public.notifications (user_id, title, body, link, email_status, alert_rule_id)
      values (r.user_id, 'Alerte Trackly', msg, link,
              case when r.channel in ('email', 'both') then 'pending' end, r.id);
      update public.alert_rules set last_fired_at = now() where id = r.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Exécution complète après une collecte
create or replace function private.after_collect()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare res jsonb;
begin
  res := jsonb_build_object(
    'metrics', private.refresh_game_metrics(),
    'niche_links', private.classify_niches(),
    'niche_snapshots', private.compute_niche_snapshots(),
    'signals', private.compute_signals(),
    'alerts', private.evaluate_alerts());
  return res;
end $$;

-- ---------------------------------------------------------------------
-- 6. Idea Checker : analyse (lecture sous RLS de l'appelant)
-- ---------------------------------------------------------------------
create or replace function public.analyze_idea(p_terms text[], p_platforms public.platform[])
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare ids uuid[]; res jsonb; matches jsonb;
begin
  if not private.has_plan('pro') then raise exception 'PLAN_REQUIRED'; end if;
  if array_length(p_terms, 1) is null or array_length(p_terms, 1) > 20 then raise exception 'BAD_TERMS'; end if;

  with t as (select distinct lower(trim(x)) term from unnest(p_terms) x where length(trim(x)) >= 3),
  scored as (
    select g.id,
           sum(case when lower(g.name) like '%' || t.term || '%' then 2
                    when lower(left(coalesce(g.description, ''), 1000)) like '%' || t.term || '%' then 1 else 0 end) score
      from public.games g cross join t
     where g.platform = any(p_platforms)
     group by g.id
  )
  select array_agg(id order by score desc), jsonb_agg(jsonb_build_object('id', id, 'score', score) order by score desc)
    into ids, matches
    from (select * from scored where score >= 2 order by score desc limit 200) s;

  -- ajoute les jeux des niches dont un mot-clé correspond
  ids := coalesce(ids, '{}') || coalesce(array(
    select gn.game_id from public.game_niches gn join public.niches ni on ni.id = gn.niche_id
     join public.games g on g.id = gn.game_id
     where g.platform = any(p_platforms)
       and exists (select 1 from unnest(ni.keywords) k, unnest(p_terms) q where lower(q) = k)
     limit 200), '{}');

  res := private.analyze_set(array(select distinct unnest(ids)));
  return coalesce(res, jsonb_build_object('total_games', 0, 'competitors', 0)) ||
         jsonb_build_object('terms', p_terms, 'platforms', p_platforms, 'match_scores', coalesce(matches, '[]'::jsonb));
end $$;
revoke all on function public.analyze_idea(text[], public.platform[]) from public, anon;
grant execute on function public.analyze_idea(text[], public.platform[]) to authenticated;

-- private.analyze_set est SECURITY DEFINER : appelable uniquement via analyze_idea (qui vérifie le plan)
revoke all on function private.refresh_game_metrics(), private.classify_niches(), private.compute_niche_snapshots(),
                       private.compute_signals(), private.evaluate_alerts(), private.after_collect(),
                       private.analyze_set(uuid[]),
                       private.market_verdict(int, numeric, numeric, int, numeric, numeric, int)
  from public, authenticated;
grant execute on function private.analyze_set(uuid[]) to authenticated;
grant execute on function private.market_verdict(int, numeric, numeric, int, numeric, numeric, int) to authenticated;
grant execute on function private.after_collect(), private.refresh_game_metrics(), private.compute_signals()
  to service_role;

-- ---------------------------------------------------------------------
-- 7. Niches de départ (taxonomie éditable)
-- ---------------------------------------------------------------------
insert into public.niches (slug, name, description, keywords) values
 ('tower-defense',  'Tower Defense',     'Défense de base par placement d''unités/tours', array['tower defense','td','defense']),
 ('anime',          'Anime',             'Jeux inspirés d''univers anime', array['anime','one piece','naruto','dragon','jjk','demon slayer']),
 ('simulator',      'Simulator',         'Boucle collecte → amélioration → rebirth', array['simulator','sim']),
 ('tycoon',         'Tycoon',            'Construction et gestion d''un business', array['tycoon','factory','business']),
 ('obby',           'Obby / Parkour',    'Parcours d''obstacles', array['obby','parkour','tower of','escape']),
 ('horror',         'Horror',            'Jeux d''horreur et de survie', array['horror','scary','backrooms','doors','piggy','nightmare']),
 ('survival',       'Survival',          'Survie, crafting, nuits', array['survival','survive','nights','forest','zombie']),
 ('roleplay',       'Roleplay / Life',   'Vie sociale, maisons, ville', array['roleplay','rp','brookhaven','life','town','city']),
 ('fishing',        'Fishing',           'Pêche', array['fishing','fish','fisch']),
 ('farming',        'Farming / Garden',  'Agriculture, jardin, plantes', array['farm','farming','garden','grow','plant']),
 ('pets',           'Pets / Collecting', 'Collection de pets/créatures', array['pet','pets','adopt','egg','hatch']),
 ('fighting',       'Fighting / PvP',    'Combat et duels', array['fight','fighting','battlegrounds','pvp','boxing','combat']),
 ('shooter',        'Shooter / FPS',     'Tir', array['shooter','fps','gun','sniper','rivals','arsenal']),
 ('racing',         'Racing / Driving',  'Courses et conduite', array['racing','race','drive','driving','car','cars','drift']),
 ('heist',          'Heist / Steal',     'Vol, cambriolage, braquage', array['steal','heist','rob','thief','jailbreak']),
 ('ragdoll',        'Ragdoll / Physics', 'Physique et ragdoll', array['ragdoll','physics','fall','destruction']),
 ('fashion',        'Fashion / Dress up','Mode, défilés, habillage', array['dress','fashion','outfit','model','style']),
 ('restaurant',     'Restaurant / Food', 'Cuisine, restaurant, café', array['restaurant','cafe','cook','cooking','food','pizza','ramen','boba']),
 ('idle',           'Idle / Incremental','Progression passive', array['idle','incremental','clicker']),
 ('party',          'Party / Minigames', 'Mini-jeux et party games', array['minigame','minigames','party','guess']),
 ('rpg',            'RPG / Adventure',   'Quêtes, donjons, progression', array['rpg','dungeon','quest','adventure','rogue']),
 ('sandbox',        'Sandbox / Building','Construction libre', array['sandbox','build','building','plane','boat']),
 ('sports',         'Sports',            'Football, basket, etc.', array['soccer','football','basketball','sports','volleyball']),
 ('strategy',       'Strategy',          'Stratégie et gestion', array['strategy','rts','4x','war','grand strategy']),
 ('cozy',           'Cozy / Wholesome',  'Jeux calmes et relaxants', array['cozy','wholesome','relaxing','cute'])
on conflict (slug) do nothing;
