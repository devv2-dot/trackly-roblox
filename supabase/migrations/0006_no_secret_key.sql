-- =====================================================================
-- TRACKLY — Migration 0006 : opérations serveur sans clé secrète
-- Les actions sensibles passent par des fonctions SECURITY DEFINER qui
-- vérifient elles-mêmes l'identité (auth.uid()), le plan, les rôles et les quotas.
-- Le site n'a donc plus besoin de SUPABASE_SECRET_KEY (sauf Stripe / suppression de compte).
-- =====================================================================

-- Compteurs publics de la page d'accueil (agrégats uniquement).
create or replace function public.landing_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'roblox', (select count(*) from public.games where platform = 'roblox'),
    'steam',  (select count(*) from public.games where platform = 'steam'),
    'moving', (select count(*) from public.latest_signals),
    'last_collect', (select max(finished_at) from public.collector_runs where status in ('ok','partial')),
    'top', coalesce((select jsonb_agg(x) from (
        select s.status, s.score, s.growth_24h, g.name, g.platform, g.thumbnail_url
          from public.latest_signals s join public.games g on g.id = s.game_id
         order by s.score desc limit 3) x), '[]'::jsonb))
$$;
revoke all on function public.landing_stats() from public;
grant execute on function public.landing_stats() to anon, authenticated;

-- Dernière collecte par plateforme.
create or replace function public.last_collect()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'any',    (select max(finished_at) from public.collector_runs where status in ('ok','partial')),
    'roblox', (select max(finished_at) from public.collector_runs where status in ('ok','partial') and collector like 'roblox%'),
    'steam',  (select max(finished_at) from public.collector_runs where status in ('ok','partial') and collector like 'steam%'))
$$;
revoke all on function public.last_collect() from public, anon;
grant execute on function public.last_collect() to authenticated;

-- Idea Checker : quota + analyse + enregistrement, résultat calculé par la base (non falsifiable).
create or replace function public.run_idea_check(p_query text, p_terms text[], p_platforms public.platform[])
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); plan public.plan_tier; lim int; ws uuid; res jsonb; new_id uuid;
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  plan := private.active_plan(uid);
  if plan is null then raise exception 'PLAN_REQUIRED'; end if;
  if char_length(coalesce(p_query, '')) not between 3 and 120 then raise exception 'BAD_QUERY'; end if;
  if array_length(p_platforms, 1) is null then raise exception 'BAD_PLATFORM'; end if;
  lim := case plan when 'pro' then 20 else 10000 end;
  if not private.consume_quota(uid, 'idea_check', interval '1 day', lim) then raise exception 'QUOTA_EXCEEDED'; end if;
  select id into ws from public.workspaces where kind = 'personal' and owner_user_id = uid;
  res := public.analyze_idea(p_terms, p_platforms);
  insert into public.idea_checks (workspace_id, created_by, query, platforms, verdict, result)
  values (ws, uid, p_query, p_platforms, (res->'verdict'->>'verdict')::public.market_status, res)
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.run_idea_check(text, text[], public.platform[]) from public, anon;
grant execute on function public.run_idea_check(text, text[], public.platform[]) to authenticated;

-- Tokens MCP : le serveur web génère le token et n'envoie que son hachage.
create or replace function public.create_mcp_token(p_label text, p_hash text, p_prefix text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); new_id uuid;
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if coalesce(private.active_plan(uid)::text, '') not in ('max', 'studio') then raise exception 'PLAN_REQUIRED'; end if;
  if p_hash !~ '^[0-9a-f]{64}$' or p_prefix !~ '^trk_[A-Za-z0-9_-]{1,12}$' then raise exception 'BAD_TOKEN'; end if;
  if (select count(*) from public.mcp_tokens where user_id = uid and revoked_at is null and expires_at > now()) >= 5 then
    raise exception 'TOO_MANY_TOKENS';
  end if;
  insert into public.mcp_tokens (user_id, label, token_hash, token_prefix, scopes)
  values (uid, left(coalesce(nullif(trim(p_label), ''), 'Claude'), 40), p_hash, p_prefix, array['read:market'])
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.create_mcp_token(text, text, text) from public, anon;
grant execute on function public.create_mcp_token(text, text, text) to authenticated;

-- TikTok Radar : ajout de vidéo (Max+), 50 ajouts par jour maximum.
create or replace function public.add_tiktok_video(p_video_id text, p_author text, p_game_id uuid, p_views bigint)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); vid uuid;
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if coalesce(private.active_plan(uid)::text, '') not in ('max', 'studio') then raise exception 'PLAN_REQUIRED'; end if;
  if p_video_id !~ '^\d{8,25}$' or p_author !~ '^[\w.-]{1,40}$' then raise exception 'BAD_VIDEO'; end if;
  if not exists (select 1 from public.games where id = p_game_id and platform = 'roblox') then raise exception 'BAD_GAME'; end if;
  if not private.consume_quota(uid, 'tiktok_add', interval '1 day', 50) then raise exception 'QUOTA_EXCEEDED'; end if;
  insert into public.tiktok_videos (video_id, url, author_handle, game_id, source, added_by)
  values (p_video_id, 'https://www.tiktok.com/@' || p_author || '/video/' || p_video_id, p_author, p_game_id, 'manual', uid)
  on conflict (video_id) do update set game_id = excluded.game_id
  returning id into vid;
  if p_views is not null and p_views >= 0 then
    insert into public.tiktok_video_snapshots (video_id, captured_at, views, source) values (vid, now(), p_views, 'manual')
    on conflict do nothing;
  end if;
  return vid;
end $$;
revoke all on function public.add_tiktok_video(text, text, uuid, bigint) from public, anon;
grant execute on function public.add_tiktok_video(text, text, uuid, bigint) to authenticated;

-- Studio : invitations (owner/admin), révocation, acceptation.
create or replace function public.create_invitation(p_email text, p_role public.studio_role, p_hash text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); sid uuid; my_role public.studio_role; seats int; used int; sname text;
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select m.studio_id, m.role into sid, my_role from public.studio_members m where m.user_id = uid limit 1;
  if sid is null or my_role not in ('owner', 'admin') then raise exception 'FORBIDDEN'; end if;
  if p_role = 'owner' or (p_role = 'admin' and my_role <> 'owner') then raise exception 'FORBIDDEN_ROLE'; end if;
  if p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(p_email) > 254 then raise exception 'BAD_EMAIL'; end if;
  if p_hash !~ '^[0-9a-f]{64}$' then raise exception 'BAD_TOKEN'; end if;
  select seats_included + seats_extra, name into seats, sname from public.studios where id = sid;
  select (select count(*) from public.studio_members where studio_id = sid)
       + (select count(*) from public.studio_invitations where studio_id = sid and accepted_at is null and revoked_at is null and expires_at > now())
    into used;
  if used >= seats then raise exception 'SEAT_LIMIT_REACHED'; end if;
  if not private.consume_quota(uid, 'invite', interval '1 day', 50) then raise exception 'QUOTA_EXCEEDED'; end if;
  insert into public.studio_invitations (studio_id, email, role, token_hash, invited_by)
  values (sid, lower(p_email), p_role, p_hash, uid);
  return jsonb_build_object('studio_name', sname);
end $$;
revoke all on function public.create_invitation(text, public.studio_role, text) from public, anon;
grant execute on function public.create_invitation(text, public.studio_role, text) to authenticated;

create or replace function public.revoke_invitation(p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.studio_invitations i set revoked_at = now()
   where i.id = p_id and private.studio_role_of(i.studio_id) in ('owner', 'admin');
end $$;
revoke all on function public.revoke_invitation(uuid) from public, anon;
grant execute on function public.revoke_invitation(uuid) to authenticated;

create or replace function public.accept_invitation(p_hash text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); inv record; mail text;
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if not private.consume_quota(uid, 'invite_accept', interval '1 hour', 20) then raise exception 'QUOTA_EXCEEDED'; end if;
  select * into inv from public.studio_invitations where token_hash = p_hash for update;
  if inv is null or inv.revoked_at is not null or inv.accepted_at is not null then return 'INVALID'; end if;
  if inv.expires_at < now() then return 'EXPIRED'; end if;
  select lower(email) into mail from auth.users where id = uid;
  if mail is distinct from lower(inv.email::text) then return 'WRONG_EMAIL:' || inv.email; end if;
  if exists (select 1 from public.studio_members where user_id = uid) then return 'ALREADY_IN_STUDIO'; end if;
  insert into public.studio_members (studio_id, user_id, role) values (inv.studio_id, uid, inv.role);
  update public.studio_invitations set accepted_at = now() where id = inv.id;
  return 'OK';
exception when others then
  if sqlerrm like '%SEAT_LIMIT%' then return 'SEAT_LIMIT'; end if;
  raise;
end $$;
revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;
