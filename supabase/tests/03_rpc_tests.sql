-- Tests des fonctions RPC de la migration 0006 (sans clé secrète).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create table if not exists tests.results3 (name text, ok boolean, detail text);
create or replace function tests.rpc(p_uid uuid, p_sql text, out res text, out err text) language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  execute format('set local role %s', case when p_uid is null then 'anon' else 'authenticated' end);
  begin execute p_sql into res; exception when others then err := sqlerrm; end;
  reset role;
end $$;
do $$
declare A uuid := '00000000-0000-0000-0000-00000000000a'; B uuid := '00000000-0000-0000-0000-00000000000b';
        C uuid := '00000000-0000-0000-0000-00000000000c'; D uuid := '00000000-0000-0000-0000-00000000000d';
        F uuid := '00000000-0000-0000-0000-00000000000f'; r record; h text := repeat('ab', 32);
begin
  r := tests.rpc(null, 'select public.landing_stats()::text');
  insert into tests.results3 values ('anon lit les compteurs publics', r.err is null and r.res like '%roblox%', coalesce(r.err, left(r.res, 80)));
  r := tests.rpc(null, $q$select public.run_idea_check('tower defense', '[["tower defense"]]'::jsonb, 1, 'roblox')::text$q$);
  insert into tests.results3 values ('anon ne lance pas d''Idea Check', r.err is not null, r.err);
  r := tests.rpc(B, $q$select public.run_idea_check('tower defense', '[["tower defense"]]'::jsonb, 1, 'roblox')::text$q$);
  insert into tests.results3 values ('sans abonnement : Idea Check refusé', r.err = 'PLAN_REQUIRED', r.err);
  r := tests.rpc(A, $q$select public.run_idea_check('tower defense', '[["tower defense"]]'::jsonb, 1, 'roblox')::text$q$);
  insert into tests.results3 values ('Pro : Idea Check enregistré avec verdict', r.err is null and exists (select 1 from public.idea_checks where id = r.res::uuid and verdict is not null and created_by = A), coalesce(r.err, r.res));
  r := tests.rpc(A, format($q$select public.create_mcp_token('x', %L, 'trk_abc')::text$q$, h));
  insert into tests.results3 values ('Pro : token MCP refusé', r.err = 'PLAN_REQUIRED', r.err);
  r := tests.rpc(D, format($q$select public.create_mcp_token('x', %L, 'trk_abc')::text$q$, h));
  insert into tests.results3 values ('Studio : token MCP créé', r.err is null and (select user_id from public.mcp_tokens where id = r.res::uuid) = D, coalesce(r.err, r.res));
  r := tests.rpc(D, $q$select public.create_mcp_token('x', 'pas-un-hash', 'trk_abc')::text$q$);
  insert into tests.results3 values ('token MCP mal formé refusé', r.err = 'BAD_TOKEN', r.err);
  r := tests.rpc(D, format($q$select public.create_invitation('x@y.fr', 'editor', %L)::text$q$, repeat('cd', 32)));
  insert into tests.results3 values ('viewer ne peut pas inviter', r.err = 'FORBIDDEN', r.err);
  r := tests.rpc(C, format($q$select public.create_invitation('new@y.fr', 'editor', %L)::text$q$, repeat('ef', 32)));
  insert into tests.results3 values ('owner invite (ou limite de sièges respectée)', r.err is null or r.err = 'SEAT_LIMIT_REACHED', coalesce(r.err, r.res));
  r := tests.rpc(B, format($q$select public.accept_invitation(%L)$q$, repeat('ef', 32)));
  insert into tests.results3 values ('mauvaise adresse : invitation refusée', r.err is not null or r.res <> 'OK', coalesce(r.err, r.res));
  r := tests.rpc(A, $q$select public.run_idea_check('x', '[["drop table games"]]'::jsonb, 1, 'roblox')::text$q$);
  insert into tests.results3 values ('Idea Check : termes invalides refusés', r.err is not null, r.err);
  r := tests.rpc(B, 'select public.last_collect()::text');
  insert into tests.results3 values ('last_collect lisible connecté', r.err is null, r.err);
end $$;
select case when ok then 'PASS' else 'FAIL' end res, name, left(coalesce(detail,''), 100) from tests.results3;
