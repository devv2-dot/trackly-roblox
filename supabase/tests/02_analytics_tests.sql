-- Tests des calculs (métriques, signaux, niches, verdicts, alertes).
-- Les jeux ci-dessous sont des FIXTURES DE TEST, créées dans une base jetable, jamais en production.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table if not exists tests.results2 (name text, ok boolean, detail text);

-- jeu qui décolle : 100 -> ~1200 joueurs en 72 h, créé il y a 10 jours
insert into public.games (id, platform, external_id, name, source_created_at)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'roblox', 't1', 'Anime Tower Defense Test', now() - interval '10 days'),
       ('aaaaaaaa-0000-0000-0000-000000000002', 'roblox', 't2', 'Big Stable Tower Defense', now() - interval '3 years'),
       ('aaaaaaaa-0000-0000-0000-000000000003', 'roblox', 't3', 'Quiet Fishing Game', now() - interval '2 years');
insert into public.game_snapshots (game_id, captured_at, players, source)
select 'aaaaaaaa-0000-0000-0000-000000000001', now() - (h || ' hours')::interval, round(100 * exp((72 - h) * 0.0345))::int, 'test'
  from generate_series(0, 72) h;
insert into public.game_snapshots (game_id, captured_at, players, source)
select 'aaaaaaaa-0000-0000-0000-000000000002', now() - (h || ' hours')::interval, 50000 + (h % 5) * 100, 'test'
  from generate_series(0, 72) h;
insert into public.game_snapshots (game_id, captured_at, players, source)
select 'aaaaaaaa-0000-0000-0000-000000000003', now() - (h || ' hours')::interval, 300, 'test'
  from generate_series(0, 72, 6) h;

-- alerte : Dan (studio) veut savoir si le jeu 1 dépasse 1000 joueurs, par e-mail
insert into public.alert_rules (user_id, kind, game_id, threshold, channel)
values ('00000000-0000-0000-0000-00000000000d', 'players_above', 'aaaaaaaa-0000-0000-0000-000000000001', 1000, 'both');

select private.after_collect();

do $$
declare m record; s record; v jsonb; n int;
begin
  select * into m from public.game_metrics where game_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  insert into tests.results2 values ('métriques calculées', m.players_now > 1000 and m.growth_24h > 1 and m.snapshot_count = 73,
     format('now=%s g24=%s g3d=%s hist=%s', m.players_now, round(m.growth_24h,2), round(m.growth_3d,2), m.history_hours));
  insert into tests.results2 values ('pas de croissance 7 j inventée (3 j d''historique)', m.growth_7d is null and m.players_7d_ago is null, null);
  insert into tests.results2 values ('pic observé', m.peak_players = m.players_now, null);

  select * into s from public.latest_signals where game_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  insert into tests.results2 values ('jeu qui décolle = breakout', s.status = 'breakout', format('%s score=%s %s', s.status, s.score, s.explanation));
  select count(*) into n from public.latest_signals where game_id = 'aaaaaaaa-0000-0000-0000-000000000002';
  insert into tests.results2 values ('gros jeu stable = pas un signal', n = 0, null);

  select count(*) into n from public.game_niches gn join public.niches ni on ni.id = gn.niche_id
   where ni.slug = 'tower-defense';
  insert into tests.results2 values ('classement niche tower-defense', n = 2, n::text);
  select count(*) into n from public.game_niches gn join public.niches ni on ni.id = gn.niche_id
   where ni.slug = 'fishing';
  insert into tests.results2 values ('classement niche fishing', n = 1, n::text);

  select rule_trace into v from public.latest_niche_snapshots ls join public.niches ni on ni.id = ls.niche_id
   where ni.slug = 'tower-defense';
  insert into tests.results2 values ('verdict niche avec explication', v->'verdict'->>'reason' is not null, v->'verdict'::text);

  select count(*) into n from public.notifications where user_id = '00000000-0000-0000-0000-00000000000d' and email_status = 'pending';
  insert into tests.results2 values ('alerte déclenchée + e-mail en attente', n = 1, n::text);
end $$;

-- relancer ne doit pas re-déclencher l'alerte (anti-spam 12 h)
select private.after_collect();
insert into tests.results2
select 'alerte non répétée', count(*) = 1, count(*)::text from public.notifications where user_id = '00000000-0000-0000-0000-00000000000d';

-- Idea Checker en tant qu'utilisateur Pro (Alice) puis sans abonnement (Bob)
do $$
declare r jsonb; err text;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  set local role authenticated;
  r := public.analyze_idea('[["tower defense","td"],["anime"]]'::jsonb, 1, 'roblox');
  reset role;
  insert into tests.results2 values ('Idea Checker trouve les concurrents', (r->>'competitors')::int = 2, r::text);
  insert into tests.results2 values ('Idea Checker donne un verdict expliqué', r->'verdict'->>'verdict' is not null, r->'verdict'->>'reason');

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
  set local role authenticated;
  begin r := public.analyze_idea('[["tower"]]'::jsonb, 1, 'roblox'); err := null;
  exception when others then err := sqlerrm; end;
  reset role;
  insert into tests.results2 values ('Idea Checker refusé sans abonnement', err = 'PLAN_REQUIRED', err);

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
  set local role authenticated;
  begin perform private.after_collect(); err := null; exception when others then err := sqlerrm; end;
  reset role;
  insert into tests.results2 values ('client ne peut pas lancer les calculs', err is not null, err);
end $$;

select case when ok then 'PASS' else 'FAIL' end res, name, left(coalesce(detail, ''), 140) detail from tests.results2;

-- 0007 : un jeu dont seule la DESCRIPTION parle de pêche n'est pas classé "fishing" (Roblox)
insert into public.games (id, platform, external_id, name, description) values
 ('aaaaaaaa-0000-0000-0000-000000000009', 'roblox', 't9', 'Brookhaven Test RP', 'fishing tycoon simulator anime horror racing pets obby');
insert into public.game_snapshots (game_id, captured_at, players, source) values ('aaaaaaaa-0000-0000-0000-000000000009', now(), 1000, 'test');
select private.after_collect();
insert into tests.results2
select 'Roblox : niches basées sur le nom seulement', array_agg(ni.slug order by ni.slug) = array['roleplay'], array_agg(ni.slug)::text
  from public.game_niches gn join public.niches ni on ni.id = gn.niche_id where gn.game_id = 'aaaaaaaa-0000-0000-0000-000000000009';
insert into tests.results2
select 'track record : jeu repéré enregistré', count(*) = 1, count(*)::text from public.game_flags where game_id = 'aaaaaaaa-0000-0000-0000-000000000001';
select case when ok then 'PASS' else 'FAIL' end res, name, left(coalesce(detail, ''), 140) detail from tests.results2 where name like '%nom seulement%' or name like 'track%';
