-- Tests d'intrusion de la base Trackly (à lancer après 00_supabase_stub.sql + migrations).
-- Chaque test tente une attaque réaliste et vérifie qu'elle échoue.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create schema tests;
create table tests.results (name text, ok boolean, detail text);

-- Exécute une requête en tant qu'utilisateur (ou anon si uid null), renvoie le nb de lignes ou l'erreur.
create function tests.run(p_uid uuid, p_sql text, out rows int, out err text)
language plpgsql as $$
begin
  rows := null; err := null;
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  execute format('set local role %s', case when p_uid is null then 'anon' else 'authenticated' end);
  begin
    execute p_sql;
    get diagnostics rows = row_count;
  exception when others then err := sqlerrm;
  end;
  reset role;
end $$;

create function tests.count_as(p_uid uuid, p_sql text) returns int language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  execute format('set local role %s', case when p_uid is null then 'anon' else 'authenticated' end);
  begin execute 'select count(*) from (' || p_sql || ') q' into n;
  exception when others then n := -1; end;
  reset role;
  return n;
end $$;

create function tests.check(p_name text, p_ok boolean, p_detail text default null) returns void
language sql as $$ insert into tests.results values (p_name, p_ok, p_detail) $$;

-- ------------------------------------------------------------------ données
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@test.dev'),   -- Pro
  ('00000000-0000-0000-0000-00000000000b', 'bob@test.dev'),     -- sans abonnement
  ('00000000-0000-0000-0000-00000000000c', 'carol@test.dev'),   -- owner studio
  ('00000000-0000-0000-0000-00000000000d', 'dan@test.dev'),     -- viewer studio
  ('00000000-0000-0000-0000-00000000000e', 'eve@test.dev'),     -- admin studio
  ('00000000-0000-0000-0000-00000000000f', 'fred@test.dev');    -- editor studio

insert into public.subscriptions (user_id, plan, status) values ('00000000-0000-0000-0000-00000000000a', 'pro', 'active');
insert into public.studios (id, name, owner_id, seats_included)
  values ('11111111-1111-1111-1111-111111111111', 'Studio C', '00000000-0000-0000-0000-00000000000c', 4);
insert into public.subscriptions (studio_id, plan, status) values ('11111111-1111-1111-1111-111111111111', 'studio', 'active');
insert into public.studio_members (studio_id, user_id, role) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000d', 'viewer'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000e', 'admin'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000f', 'editor');

insert into public.games (platform, external_id, name) values ('roblox', '994732206', 'Test Game');

create temp view ws as
  select w.id, coalesce(u.email, 'studio') as who from public.workspaces w left join auth.users u on u.id = w.owner_user_id;
grant select on ws to authenticated, anon;

-- Note privée d'Alice
insert into public.notes (workspace_id, title, created_by)
  select id, 'secret alice', '00000000-0000-0000-0000-00000000000a' from ws where who = 'alice@test.dev';
-- Note perso de Carol (owner studio) — ne doit PAS être visible par le studio
insert into public.notes (workspace_id, title, created_by)
  select id, 'perso carol', '00000000-0000-0000-0000-00000000000c' from ws where who = 'carol@test.dev';

-- ------------------------------------------------------------------ tests
do $$
declare
  A uuid := '00000000-0000-0000-0000-00000000000a'; B uuid := '00000000-0000-0000-0000-00000000000b';
  C uuid := '00000000-0000-0000-0000-00000000000c'; D uuid := '00000000-0000-0000-0000-00000000000d';
  E uuid := '00000000-0000-0000-0000-00000000000e'; F uuid := '00000000-0000-0000-0000-00000000000f';
  S uuid := '11111111-1111-1111-1111-111111111111';
  wsA uuid; wsB uuid; wsS uuid; r record; n int;
begin
  select id into wsA from public.workspaces where owner_user_id = A;
  select id into wsB from public.workspaces where owner_user_id = B;
  select id into wsS from public.workspaces where studio_id = S;

  -- 1. Visiteur non connecté
  perform tests.check('anon ne lit pas les jeux', tests.count_as(null, 'select * from public.games') = -1);
  perform tests.check('anon ne lit pas les profils', tests.count_as(null, 'select * from public.profiles') = -1);

  -- 2. Gating abonnement
  perform tests.check('sans abonnement : 0 jeu visible', tests.count_as(B, 'select * from public.games') = 0);
  perform tests.check('Pro : jeux visibles', tests.count_as(A, 'select * from public.games') = 1);
  perform tests.check('membre Studio : jeux visibles', tests.count_as(D, 'select * from public.games') = 1);

  -- 3. Escalade d'abonnement
  r := tests.run(B, format($q$insert into public.subscriptions (user_id, plan, status) values (%L,'max','active')$q$, B));
  perform tests.check('client ne peut pas s''offrir un abonnement', r.err is not null, r.err);
  r := tests.run(A, $q$update public.subscriptions set plan = 'studio'$q$);
  perform tests.check('client ne peut pas modifier son abonnement', r.err is not null or r.rows = 0, r.err);

  -- 4. Isolation des workspaces personnels
  perform tests.check('B ne voit pas les notes d''Alice', tests.count_as(B, 'select * from public.notes') = 0);
  r := tests.run(B, format($q$insert into public.notes (workspace_id, title) values (%L, 'pwn')$q$, wsA));
  perform tests.check('B ne peut pas écrire chez Alice', r.err is not null, r.err);
  r := tests.run(B, $q$update public.notes set title = 'pwn'$q$);
  perform tests.check('B ne modifie aucune note d''autrui', r.rows = 0 and r.err is null);
  r := tests.run(B, $q$delete from public.notes$q$);
  perform tests.check('B ne supprime aucune note d''autrui', r.rows = 0 and r.err is null);

  -- 5. Séparation perso / studio
  perform tests.check('membres studio ne voient pas le perso de Carol',
    tests.count_as(D, $q$select * from public.notes where title = 'perso carol'$q$) = 0
    and tests.count_as(E, $q$select * from public.notes where title = 'perso carol'$q$) = 0);
  r := tests.run(A, format($q$update public.notes set workspace_id = %L where title = 'secret alice'$q$, wsS));
  perform tests.check('impossible de déplacer une note vers un autre workspace', r.err is not null, r.err);

  -- 6. Rôles Studio
  r := tests.run(D, format($q$insert into public.notes (workspace_id, title) values (%L, 'viewer note')$q$, wsS));
  perform tests.check('viewer ne peut pas écrire dans le studio', r.err is not null, r.err);
  r := tests.run(F, format($q$insert into public.notes (workspace_id, title) values (%L, 'editor note')$q$, wsS));
  perform tests.check('editor peut écrire dans le studio', r.err is null, r.err);
  perform tests.check('viewer lit le studio', tests.count_as(D, $q$select * from public.notes where title = 'editor note'$q$) = 1);
  perform tests.check('non-membre ne lit pas le studio', tests.count_as(A, $q$select * from public.notes where title = 'editor note'$q$) = 0);

  r := tests.run(D, format($q$update public.studio_members set role = 'owner' where user_id = %L$q$, D));
  perform tests.check('viewer ne s''auto-promeut pas', r.err is not null or r.rows = 0, r.err);
  r := tests.run(E, format($q$update public.studio_members set role = 'owner' where user_id = %L$q$, D));
  perform tests.check('admin ne crée pas d''owner', r.err is not null, r.err);
  r := tests.run(E, format($q$update public.studio_members set role = 'viewer' where user_id = %L$q$, C));
  perform tests.check('admin ne rétrograde pas l''owner', r.err is not null, r.err);
  r := tests.run(E, format($q$delete from public.studio_members where user_id = %L$q$, C));
  perform tests.check('admin ne supprime pas l''owner', r.err is not null, r.err);
  r := tests.run(C, format($q$delete from public.studio_members where user_id = %L$q$, C));
  perform tests.check('le dernier owner ne peut pas partir', r.err is not null, r.err);
  r := tests.run(E, format($q$update public.studio_members set role = 'editor' where user_id = %L$q$, D));
  perform tests.check('admin peut promouvoir viewer -> editor', r.err is null and r.rows = 1, r.err);
  r := tests.run(A, format($q$insert into public.studio_members (studio_id, user_id, role) values (%L, %L, 'owner')$q$, S, A));
  perform tests.check('impossible de rejoindre un studio sans invitation', r.err is not null, r.err);

  -- 7. Usurpation d'auteur
  r := tests.run(A, format($q$insert into public.notes (workspace_id, title, created_by) values (%L, 'spoof', %L)$q$, wsA, B));
  select created_by into r from public.notes where title = 'spoof';
  perform tests.check('created_by forcé à l''utilisateur réel', (select created_by from public.notes where title = 'spoof') = A);

  -- 8. Idea Checker : résultat non falsifiable
  r := tests.run(A, format($q$insert into public.idea_checks (workspace_id, query, platforms, verdict) values (%L, 'x idea', '{roblox}', 'open')$q$, wsA));
  perform tests.check('client ne peut pas imposer un verdict', r.err is not null, r.err);
  r := tests.run(A, format($q$insert into public.idea_checks (workspace_id, query, platforms) values (%L, 'x idea', '{roblox}')$q$, wsA));
  perform tests.check('client peut soumettre une idée', r.err is null, r.err);

  -- 9. Données de marché en lecture seule
  r := tests.run(A, $q$update public.game_snapshots set players = 999999$q$);
  perform tests.check('client ne modifie pas les snapshots', r.err is not null, r.err);
  r := tests.run(A, $q$insert into public.games (platform, external_id, name) values ('steam','1','fake')$q$);
  perform tests.check('client n''injecte pas de faux jeu', r.err is not null, r.err);
  perform tests.check('collector_runs invisible', tests.count_as(A, 'select * from public.collector_runs') = -1);

  -- 10. Tokens MCP
  insert into public.mcp_tokens (user_id, token_hash, token_prefix) values (A, 'deadbeefhash', 'trk_ab12');
  perform tests.check('hash du token MCP illisible', tests.count_as(A, 'select token_hash from public.mcp_tokens') = -1);
  perform tests.check('B ne voit pas les tokens d''Alice', tests.count_as(B, 'select id from public.mcp_tokens') = 0);
  r := tests.run(A, $q$update public.mcp_tokens set scopes = '{admin}'$q$);
  perform tests.check('impossible d''élargir les scopes', r.err is not null, r.err);
  r := tests.run(A, $q$update public.mcp_tokens set revoked_at = now()$q$);
  perform tests.check('révocation possible', r.err is null and r.rows = 1, r.err);

  -- 11. Alertes réservées Max+
  r := tests.run(A, format($q$insert into public.alert_rules (user_id, kind, game_id, threshold) select %L, 'players_above', id, 5000 from public.games limit 1$q$, A));
  perform tests.check('alerte perso refusée en Pro', r.err is not null, r.err);
  r := tests.run(D, format($q$insert into public.alert_rules (user_id, kind, game_id, threshold) select %L, 'players_above', id, 5000 from public.games limit 1$q$, D));
  perform tests.check('alerte perso acceptée en Studio', r.err is null, r.err);

  -- 12. Sièges Studio (limite 4 dans ce test)
  begin
    insert into public.studio_members (studio_id, user_id, role) values (S, A, 'viewer');
    perform tests.check('limite de sièges', false, 'insertion acceptée');
  exception when others then perform tests.check('limite de sièges', sqlerrm = 'SEAT_LIMIT_REACHED', sqlerrm);
  end;

  -- 13. Tâches uniquement en Studio
  r := tests.run(A, format($q$insert into public.tasks (workspace_id, title) values (%L, 't')$q$, wsA));
  perform tests.check('pas de tâches dans un workspace perso', r.err is not null, r.err);
  r := tests.run(F, format($q$insert into public.tasks (workspace_id, title, assignee_id) values (%L, 't', %L)$q$, wsS, A));
  perform tests.check('assignation à un non-membre refusée', r.err is not null, r.err);
  r := tests.run(F, format($q$insert into public.tasks (workspace_id, title, assignee_id) values (%L, 't', %L)$q$, wsS, D));
  perform tests.check('tâche assignée à un membre', r.err is null, r.err);
  perform tests.check('activité studio journalisée', (select count(*) from public.activity_log where workspace_id = wsS) >= 2);
  r := tests.run(F, format($q$insert into public.activity_log (workspace_id, action, entity_type) values (%L,'x','x')$q$, wsS));
  perform tests.check('journal non falsifiable', r.err is not null, r.err);

  -- 14. Profils
  r := tests.run(A, format($q$update public.profiles set id = %L$q$, B));
  perform tests.check('impossible de changer l''id du profil', r.err is not null, r.err);
  perform tests.check('A ne voit pas le profil de B', tests.count_as(A, 'select * from public.profiles') = 1);
  perform tests.check('membres studio se voient', tests.count_as(D, 'select * from public.profiles') = 4);
end $$;

select case when ok then 'PASS' else 'FAIL' end as res, name, coalesce(detail,'') as detail from tests.results;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from tests.results;
