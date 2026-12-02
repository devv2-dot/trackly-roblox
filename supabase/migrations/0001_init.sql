-- =====================================================================
-- TRACKLY — Migration 0001 : schéma initial + sécurité (RLS)
-- Cible : Supabase (PostgreSQL 15+)
--
-- Principes de sécurité appliqués dans tout le fichier :
--   1. RLS activée sur chaque table du schéma public (le propriétaire, utilisé
--      uniquement côté serveur par les fonctions SECURITY DEFINER, la contourne).
--   2. Aucun privilège pour le rôle `anon` (visiteur non connecté) :
--      les pages publiques passent par des vues/API serveur dédiées.
--   3. Les données de marché ne sont écrites QUE par les collecteurs
--      (rôle service_role, qui contourne la RLS côté serveur uniquement).
--   4. Abonnements, rôles, quotas, tokens : jamais modifiables par le client.
--   5. Tout ce qui est privé est rattaché à un `workspace` :
--      personnel (1 seul utilisateur) ou studio (membres + rôles).
--      => séparation stricte Workspace perso / Workspace Studio.
--   6. Fonctions d'aide en SECURITY DEFINER dans un schéma `private`
--      non exposé par l'API, avec search_path vide (anti-détournement).
--   7. Secrets (tokens d'invitation, tokens MCP) stockés uniquement hachés.
-- =====================================================================

create extension if not exists pgcrypto;
create schema if not exists extensions;
create extension if not exists citext;

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.platform        as enum ('roblox', 'steam');
create type public.plan_tier       as enum ('pro', 'max', 'studio');
create type public.sub_status      as enum ('trialing', 'active', 'past_due', 'canceled', 'incomplete');
create type public.studio_role     as enum ('owner', 'admin', 'editor', 'viewer');
create type public.workspace_kind  as enum ('personal', 'studio');
create type public.market_status   as enum ('open', 'forming', 'heating', 'crowded', 'dominated', 'established');
create type public.signal_status   as enum ('breakout', 'rising', 'watching');
create type public.task_status     as enum ('todo', 'in_progress', 'done');
create type public.task_priority   as enum ('low', 'medium', 'high', 'urgent');
create type public.ref_type        as enum ('game', 'niche', 'idea_check');
create type public.alert_kind      as enum ('players_above', 'players_below', 'growth_above', 'drop_above', 'niche_accelerating', 'new_competitor');
create type public.alert_channel   as enum ('in_app', 'email', 'both');

-- =====================================================================
-- A. COMPTES, ABONNEMENTS, STUDIOS
-- =====================================================================

create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text check (char_length(display_name) between 1 and 60),
  avatar_url    text check (avatar_url is null or avatar_url ~ '^https://'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.studios (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 2 and 60),
  owner_id        uuid not null references auth.users(id) on delete restrict,
  seats_included  int  not null default 10 check (seats_included >= 1),
  seats_extra     int  not null default 0  check (seats_extra >= 0),
  created_at      timestamptz not null default now()
);

create table public.studio_members (
  studio_id  uuid not null references public.studios(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       public.studio_role not null default 'viewer',
  joined_at  timestamptz not null default now(),
  primary key (studio_id, user_id)
);
create index on public.studio_members (user_id);

-- Abonnement : appartient soit à un utilisateur (Pro/Max), soit à un studio.
-- Écrit UNIQUEMENT par le webhook de paiement (service_role).
create table public.subscriptions (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid references auth.users(id) on delete cascade,
  studio_id              uuid references public.studios(id) on delete cascade,
  plan                   public.plan_tier not null,
  status                 public.sub_status not null,
  provider               text not null default 'stripe',
  provider_customer_id   text,
  provider_sub_id        text unique,
  current_period_end     timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check ((user_id is null) <> (studio_id is null)),
  check ((plan = 'studio') = (studio_id is not null))
);
create index on public.subscriptions (user_id);
create index on public.subscriptions (studio_id);

create table public.studio_invitations (
  id           uuid primary key default gen_random_uuid(),
  studio_id    uuid not null references public.studios(id) on delete cascade,
  email        citext not null,
  role         public.studio_role not null default 'viewer' check (role <> 'owner'),
  token_hash   text not null unique,              -- sha256 du token envoyé par e-mail
  invited_by   uuid not null references auth.users(id),
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_at  timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now()
);
create unique index studio_invitations_pending_uniq
  on public.studio_invitations (studio_id, email)
  where accepted_at is null and revoked_at is null;

-- =====================================================================
-- B. WORKSPACES (séparation perso / studio)
-- =====================================================================

create table public.workspaces (
  id             uuid primary key default gen_random_uuid(),
  kind           public.workspace_kind not null,
  owner_user_id  uuid references auth.users(id) on delete cascade,
  studio_id      uuid unique references public.studios(id) on delete cascade,
  name           text not null default 'Workspace',
  created_at     timestamptz not null default now(),
  check (
    (kind = 'personal' and owner_user_id is not null and studio_id is null) or
    (kind = 'studio'   and studio_id is not null and owner_user_id is null)
  )
);
create unique index workspaces_one_personal on public.workspaces (owner_user_id) where kind = 'personal';

-- =====================================================================
-- C. DONNÉES DE MARCHÉ (écrites par les collecteurs uniquement)
-- =====================================================================

create table public.games (
  id                  uuid primary key default gen_random_uuid(),
  platform            public.platform not null,
  external_id         text not null,          -- universeId Roblox / appid Steam
  root_place_id       text,                   -- Roblox uniquement
  name                text not null,
  description         text,
  creator_name        text,
  creator_external_id text,
  genre               text,
  thumbnail_url       text,
  source_created_at   timestamptz,            -- date de création côté plateforme
  source_updated_at   timestamptz,            -- dernière mise à jour connue
  release_date        date,                   -- Steam
  first_seen_at       timestamptz not null default now(),  -- 1re observation Trackly
  last_seen_at        timestamptz not null default now(),
  is_active           boolean not null default true,
  unique (platform, external_id)
);
create index games_name_trgm_ready on public.games (platform, lower(name));

-- Une ligne par observation. NULL = métrique non disponible (jamais 0 inventé).
create table public.game_snapshots (
  id            bigint generated always as identity primary key,
  game_id       uuid not null references public.games(id) on delete cascade,
  captured_at   timestamptz not null,
  players       int    check (players >= 0),
  visits        bigint check (visits >= 0),
  favorites     bigint check (favorites >= 0),
  likes         bigint check (likes >= 0),
  dislikes      bigint check (dislikes >= 0),
  reviews_total    int check (reviews_total >= 0),
  reviews_positive int check (reviews_positive >= 0),
  source        text not null,                -- ex: 'roblox.games.v1', 'steam.GetNumberOfCurrentPlayers'
  unique (game_id, captured_at)
);
create index on public.game_snapshots (game_id, captured_at desc);
create index on public.game_snapshots (captured_at);

create table public.niches (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  name         text not null,
  description  text,
  keywords     text[] not null default '{}',
  created_at   timestamptz not null default now()
);

create table public.game_niches (
  game_id     uuid not null references public.games(id) on delete cascade,
  niche_id    uuid not null references public.niches(id) on delete cascade,
  confidence  numeric(3,2) not null check (confidence between 0 and 1),
  method      text not null,                  -- 'keyword', 'embedding', 'manual'
  primary key (game_id, niche_id)
);
create index on public.game_niches (niche_id);

create table public.niche_snapshots (
  id               bigint generated always as identity primary key,
  niche_id         uuid not null references public.niches(id) on delete cascade,
  platform         public.platform,
  captured_at      timestamptz not null,
  game_count       int not null,
  total_players    bigint,
  leader_share     numeric(5,4),              -- part du n°1
  hhi              numeric(6,4),              -- indice de concentration
  new_games_7d     int,
  growth_7d        numeric,
  status           public.market_status,
  rule_trace       jsonb not null default '{}'::jsonb,   -- règles ayant mené au statut (transparence)
  unique (niche_id, platform, captured_at)
);

create table public.game_signals (
  id            bigint generated always as identity primary key,
  game_id       uuid not null references public.games(id) on delete cascade,
  computed_at   timestamptz not null,
  status        public.signal_status not null,
  score         numeric(5,2) not null check (score between 0 and 100),
  growth_24h    numeric,
  growth_3d     numeric,
  growth_7d     numeric,
  data_points   int not null,                 -- nb de snapshots utilisés
  history_hours numeric not null,             -- historique réellement disponible
  explanation   jsonb not null default '{}'::jsonb
);
create index on public.game_signals (computed_at desc, status);
create index on public.game_signals (game_id, computed_at desc);

create table public.tiktok_videos (
  id             uuid primary key default gen_random_uuid(),
  video_id       text not null unique,
  url            text not null check (url ~ '^https://(www\.)?tiktok\.com/'),
  author_handle  text,
  game_id        uuid references public.games(id) on delete set null,
  posted_at      timestamptz,
  source         text not null,               -- 'manual', 'oembed', 'provider:<nom>'
  first_seen_at  timestamptz not null default now()
);
create table public.tiktok_video_snapshots (
  video_id     uuid not null references public.tiktok_videos(id) on delete cascade,
  captured_at  timestamptz not null,
  views        bigint,
  likes        bigint,
  primary key (video_id, captured_at)
);

create table public.collector_runs (
  id           bigint generated always as identity primary key,
  collector    text not null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  status       text not null default 'running' check (status in ('running','ok','partial','error')),
  items_ok     int not null default 0,
  items_failed int not null default 0,
  error        text
);
create index on public.collector_runs (collector, started_at desc);

-- =====================================================================
-- D. CONTENU PRIVÉ (rattaché à un workspace)
-- =====================================================================

create table public.folders (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  parent_id     uuid references public.folders(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 80),
  created_by    uuid not null references auth.users(id),
  created_at    timestamptz not null default now()
);
create index on public.folders (workspace_id);

create table public.notes (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  folder_id     uuid references public.folders(id) on delete set null,
  title         text not null default '' check (char_length(title) <= 200),
  content       jsonb not null default '{}'::jsonb,   -- document riche (TipTap/ProseMirror)
  is_favorite   boolean not null default false,
  archived_at   timestamptz,
  created_by    uuid not null references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (pg_column_size(content) < 1000000)
);
create index on public.notes (workspace_id, archived_at);

create table public.tags (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  color         text not null default '#6b7280' check (color ~ '^#[0-9a-fA-F]{6}$'),
  unique (workspace_id, name)
);

create table public.note_tags (
  note_id  uuid not null references public.notes(id) on delete cascade,
  tag_id   uuid not null references public.tags(id) on delete cascade,
  primary key (note_id, tag_id)
);

create table public.note_refs (
  id        uuid primary key default gen_random_uuid(),
  note_id   uuid not null references public.notes(id) on delete cascade,
  ref_type  public.ref_type not null,
  ref_id    uuid not null
);

create table public.tracked_games (
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  game_id       uuid not null references public.games(id) on delete cascade,
  added_by      uuid not null references auth.users(id),
  added_at      timestamptz not null default now(),
  primary key (workspace_id, game_id)
);

create table public.idea_checks (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  created_by    uuid not null references auth.users(id),
  query         text not null check (char_length(query) between 2 and 120),
  platforms     public.platform[] not null,
  verdict       public.market_status,
  result        jsonb not null default '{}'::jsonb,   -- rempli par le serveur, jamais par le client
  created_at    timestamptz not null default now()
);

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 200),
  description   text,
  status        public.task_status not null default 'todo',
  priority      public.task_priority not null default 'medium',
  assignee_id   uuid references auth.users(id) on delete set null,
  due_date      date,
  created_by    uuid not null references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on public.tasks (workspace_id, status);

create table public.task_comments (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  author_id   uuid not null references auth.users(id),
  body        text not null check (char_length(body) between 1 and 5000),
  created_at  timestamptz not null default now()
);

create table public.activity_log (
  id            bigint generated always as identity primary key,
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  actor_id      uuid references auth.users(id) on delete set null,
  action        text not null,
  entity_type   text not null,
  entity_id     uuid,
  meta          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index on public.activity_log (workspace_id, created_at desc);

-- =====================================================================
-- E. ALERTES, NOTIFICATIONS, MCP, QUOTAS
-- =====================================================================

create table public.alert_rules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        public.alert_kind not null,
  game_id     uuid references public.games(id) on delete cascade,
  niche_id    uuid references public.niches(id) on delete cascade,
  threshold   numeric not null,
  channel     public.alert_channel not null default 'in_app',
  enabled     boolean not null default true,
  last_fired_at timestamptz,
  created_at  timestamptz not null default now(),
  check (game_id is not null or niche_id is not null)
);

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null,
  body        text,
  link        text check (link is null or link ~ '^/'),   -- liens internes uniquement
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index on public.notifications (user_id, read_at, created_at desc);

-- Tokens MCP : seul le hash est stocké. Le token clair n'est montré qu'une fois.
create table public.mcp_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  label         text not null default 'Claude',
  token_hash    text not null unique,
  token_prefix  text not null,                  -- ex: "trk_live_ab12" pour l'affichage
  scopes        text[] not null default array['read:market'],
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  expires_at    timestamptz not null default now() + interval '90 days',
  revoked_at    timestamptz
);
create index on public.mcp_tokens (user_id);

create table public.usage_counters (
  user_id       uuid not null references auth.users(id) on delete cascade,
  bucket        text not null,                  -- 'mcp', 'idea_check', ...
  window_start  timestamptz not null,
  count         int not null default 0,
  primary key (user_id, bucket, window_start)
);

-- =====================================================================
-- F. FONCTIONS D'AIDE (schéma private, SECURITY DEFINER, search_path vide)
-- =====================================================================

create or replace function private.active_plan(p_user uuid)
returns public.plan_tier language sql stable security definer set search_path = '' as $$
  select s.plan from (
    select s.plan from public.subscriptions s
     where s.user_id = p_user and s.status in ('active','trialing')
       and (s.current_period_end is null or s.current_period_end > now())
    union all
    select s.plan from public.subscriptions s
      join public.studio_members m on m.studio_id = s.studio_id
     where m.user_id = p_user and s.status in ('active','trialing')
       and (s.current_period_end is null or s.current_period_end > now())
  ) s
  order by case s.plan when 'studio' then 3 when 'max' then 2 else 1 end desc
  limit 1
$$;

create or replace function private.has_plan(p_min public.plan_tier)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    (case private.active_plan((select auth.uid())) when 'studio' then 3 when 'max' then 2 when 'pro' then 1 end)
    >= (case p_min when 'studio' then 3 when 'max' then 2 else 1 end), false)
$$;

create or replace function private.studio_role_of(p_studio uuid)
returns public.studio_role language sql stable security definer set search_path = '' as $$
  select role from public.studio_members where studio_id = p_studio and user_id = (select auth.uid())
$$;

-- Lecture d'un workspace : propriétaire du perso, ou membre du studio.
create or replace function private.can_read_ws(p_ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspaces w
     where w.id = p_ws and (
       (w.kind = 'personal' and w.owner_user_id = (select auth.uid()))
       or (w.kind = 'studio' and exists (
             select 1 from public.studio_members m
              where m.studio_id = w.studio_id and m.user_id = (select auth.uid())))
     )
  )
$$;

-- Écriture : propriétaire du perso, ou owner/admin/editor du studio (viewer = lecture seule).
create or replace function private.can_write_ws(p_ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspaces w
     where w.id = p_ws and (
       (w.kind = 'personal' and w.owner_user_id = (select auth.uid()))
       or (w.kind = 'studio' and exists (
             select 1 from public.studio_members m
              where m.studio_id = w.studio_id and m.user_id = (select auth.uid())
                and m.role in ('owner','admin','editor')))
     )
  )
$$;

create or replace function private.is_studio_ws(p_ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspaces where id = p_ws and kind = 'studio')
$$;

revoke all on all functions in schema private from public;
grant usage on schema private to authenticated;
grant execute on all functions in schema private to authenticated;

-- =====================================================================
-- G. TRIGGERS D'INTÉGRITÉ
-- =====================================================================

-- Nouveau compte -> profil + workspace personnel (côté serveur, pas client).
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)), 60));
  insert into public.workspaces (kind, owner_user_id, name) values ('personal', new.id, 'Mon workspace');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Nouveau studio -> owner membre + workspace studio.
create or replace function private.handle_new_studio()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.studio_members (studio_id, user_id, role) values (new.id, new.owner_id, 'owner');
  insert into public.workspaces (kind, studio_id, name) values ('studio', new.id, new.name);
  return new;
end $$;
create trigger on_studio_created after insert on public.studios
  for each row execute function private.handle_new_studio();

-- Limite de sièges (10 inclus + extras payés).
create or replace function private.enforce_seats()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_max int; v_count int;
begin
  select seats_included + seats_extra into v_max from public.studios where id = new.studio_id for update;
  select count(*) into v_count from public.studio_members where studio_id = new.studio_id;
  if v_count >= v_max then raise exception 'SEAT_LIMIT_REACHED' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger studio_members_seats before insert on public.studio_members
  for each row execute function private.enforce_seats();

-- Protection des rôles : personne ne s'auto-promeut, un admin ne touche
-- ni aux owners ni ne crée d'owner, et le dernier owner ne peut pas partir.
create or replace function private.guard_member_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_actor_role public.studio_role; v_owners int; v_uid uuid := (select auth.uid());
begin
  if v_uid is null then return coalesce(new, old); end if;  -- service_role / triggers internes
  select role into v_actor_role from public.studio_members
   where studio_id = coalesce(new.studio_id, old.studio_id) and user_id = v_uid;

  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id or new.studio_id <> old.studio_id then
      raise exception 'IMMUTABLE_KEYS';
    end if;
    if old.user_id = v_uid then raise exception 'CANNOT_CHANGE_OWN_ROLE'; end if;
    if v_actor_role = 'admin' and (old.role = 'owner' or new.role in ('owner','admin')) then
      raise exception 'ADMIN_CANNOT_MANAGE_OWNERS_OR_ADMINS';
    end if;
  end if;

  if tg_op = 'DELETE' then
    if v_actor_role = 'admin' and old.role in ('owner','admin') and old.user_id <> v_uid then
      raise exception 'ADMIN_CANNOT_REMOVE_OWNERS_OR_ADMINS';
    end if;
  end if;

  if (tg_op = 'DELETE' or (tg_op = 'UPDATE' and new.role <> 'owner')) and old.role = 'owner' then
    select count(*) into v_owners from public.studio_members
     where studio_id = old.studio_id and role = 'owner';
    if v_owners <= 1 then raise exception 'LAST_OWNER'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger studio_members_guard before update or delete on public.studio_members
  for each row execute function private.guard_member_change();

-- created_by / author_id / added_by toujours = utilisateur courant (anti-usurpation).
create or replace function private.stamp_creator()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then return new; end if;
  if tg_table_name in ('folders','notes','tasks','idea_checks') then new.created_by := v_uid;
  elsif tg_table_name = 'task_comments' then new.author_id := v_uid;
  elsif tg_table_name = 'tracked_games' then new.added_by := v_uid;
  end if;
  return new;
end $$;
create trigger stamp before insert on public.folders       for each row execute function private.stamp_creator();
create trigger stamp before insert on public.notes         for each row execute function private.stamp_creator();
create trigger stamp before insert on public.tasks         for each row execute function private.stamp_creator();
create trigger stamp before insert on public.idea_checks   for each row execute function private.stamp_creator();
create trigger stamp before insert on public.task_comments for each row execute function private.stamp_creator();
create trigger stamp before insert on public.tracked_games for each row execute function private.stamp_creator();

-- Un dossier parent / une note / un tag doivent rester dans le même workspace.
create or replace function private.same_ws_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Note : plpgsql ne court-circuite pas les champs de NEW, d'où les IF imbriqués par table.
  if tg_table_name = 'folders' then
    if new.parent_id is not null and
       (select workspace_id from public.folders where id = new.parent_id) is distinct from new.workspace_id then
      raise exception 'CROSS_WORKSPACE_REFERENCE';
    end if;
  elsif tg_table_name = 'notes' then
    if new.folder_id is not null and
       (select workspace_id from public.folders where id = new.folder_id) is distinct from new.workspace_id then
      raise exception 'CROSS_WORKSPACE_REFERENCE';
    end if;
  elsif tg_table_name = 'note_tags' then
    if (select workspace_id from public.notes where id = new.note_id) is distinct from
       (select workspace_id from public.tags  where id = new.tag_id) then
      raise exception 'CROSS_WORKSPACE_REFERENCE';
    end if;
  elsif tg_table_name = 'tasks' then
    if new.assignee_id is not null and not exists (
         select 1 from public.workspaces w join public.studio_members m on m.studio_id = w.studio_id
          where w.id = new.workspace_id and m.user_id = new.assignee_id) then
      raise exception 'ASSIGNEE_NOT_MEMBER';
    end if;
  end if;
  return new;
end $$;
create trigger same_ws before insert or update on public.folders   for each row execute function private.same_ws_check();
create trigger same_ws before insert or update on public.notes     for each row execute function private.same_ws_check();
create trigger same_ws before insert or update on public.note_tags for each row execute function private.same_ws_check();
create trigger same_ws before insert or update on public.tasks     for each row execute function private.same_ws_check();

-- Interdit de déplacer une ligne vers un autre workspace via UPDATE.
create or replace function private.lock_workspace_id()
returns trigger language plpgsql as $$
begin
  if new.workspace_id <> old.workspace_id then raise exception 'WORKSPACE_ID_IMMUTABLE'; end if;
  return new;
end $$;
create trigger lock_ws before update on public.folders  for each row execute function private.lock_workspace_id();
create trigger lock_ws before update on public.notes    for each row execute function private.lock_workspace_id();
create trigger lock_ws before update on public.tags     for each row execute function private.lock_workspace_id();
create trigger lock_ws before update on public.tasks    for each row execute function private.lock_workspace_id();

-- Journal d'activité Studio (écrit par trigger, jamais par le client).
create or replace function private.log_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_id uuid;
begin
  v_ws := case when tg_op = 'DELETE' then old.workspace_id else new.workspace_id end;
  v_id := case when tg_op = 'DELETE' then old.id else new.id end;
  if exists (select 1 from public.workspaces where id = v_ws and kind = 'studio') then
    insert into public.activity_log (workspace_id, actor_id, action, entity_type, entity_id)
    values (v_ws, (select auth.uid()), lower(tg_op), tg_table_name, v_id);
  end if;
  return coalesce(new, old);
end $$;
create trigger log after insert or update or delete on public.notes for each row execute function private.log_activity();
create trigger log after insert or update or delete on public.tasks for each row execute function private.log_activity();

-- updated_at
create or replace function private.touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger touch before update on public.profiles for each row execute function private.touch_updated_at();
create trigger touch before update on public.notes    for each row execute function private.touch_updated_at();
create trigger touch before update on public.tasks    for each row execute function private.touch_updated_at();

-- =====================================================================
-- H. PRIVILÈGES DE BASE : on ferme tout, puis on ouvre au cas par cas
-- =====================================================================

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- =====================================================================
-- I. POLITIQUES RLS
-- =====================================================================

-- Profils : chacun voit le sien + ceux des membres de ses studios.
grant select, update (display_name, avatar_url) on public.profiles to authenticated;
create policy profiles_read on public.profiles for select to authenticated using (
  id = (select auth.uid()) or exists (
    select 1 from public.studio_members a join public.studio_members b on a.studio_id = b.studio_id
     where a.user_id = (select auth.uid()) and b.user_id = profiles.id)
);
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Abonnements : lecture seule de ses propres abonnements (ou de son studio si owner/admin).
grant select on public.subscriptions to authenticated;
create policy subs_read on public.subscriptions for select to authenticated using (
  user_id = (select auth.uid())
  or (studio_id is not null and private.studio_role_of(studio_id) in ('owner','admin'))
);

-- Studios : création réservée à un abonnement Studio actif est gérée côté serveur
-- (le webhook de paiement crée le studio). Le client ne fait que lire / renommer.
grant select, update (name) on public.studios to authenticated;
create policy studios_read on public.studios for select to authenticated
  using (private.studio_role_of(id) is not null);
create policy studios_update on public.studios for update to authenticated
  using (private.studio_role_of(id) in ('owner','admin'))
  with check (private.studio_role_of(id) in ('owner','admin'));

grant select, update (role), delete on public.studio_members to authenticated;
create policy members_read on public.studio_members for select to authenticated
  using (private.studio_role_of(studio_id) is not null);
create policy members_update on public.studio_members for update to authenticated
  using (private.studio_role_of(studio_id) in ('owner','admin'))
  with check (private.studio_role_of(studio_id) in ('owner','admin'));
create policy members_delete on public.studio_members for delete to authenticated
  using (private.studio_role_of(studio_id) in ('owner','admin') or user_id = (select auth.uid()));

-- Invitations : lecture par owner/admin. Création/acceptation via route serveur
-- (génération du token, hachage, envoi e-mail, vérification de l'adresse).
grant select on public.studio_invitations to authenticated;
create policy invitations_read on public.studio_invitations for select to authenticated
  using (private.studio_role_of(studio_id) in ('owner','admin'));

-- Workspaces : lecture si accès ; création/suppression uniquement par triggers serveur.
grant select on public.workspaces to authenticated;
create policy ws_read on public.workspaces for select to authenticated using (private.can_read_ws(id));

-- Données de marché : lecture pour tout abonné actif. Aucune écriture client.
grant select on public.games, public.game_snapshots, public.niches, public.game_niches,
               public.niche_snapshots, public.game_signals, public.tiktok_videos,
               public.tiktok_video_snapshots to authenticated;
create policy market_read on public.games                  for select to authenticated using (private.has_plan('pro'));
create policy market_read on public.game_snapshots         for select to authenticated using (private.has_plan('pro'));
create policy market_read on public.niches                 for select to authenticated using (private.has_plan('pro'));
create policy market_read on public.game_niches            for select to authenticated using (private.has_plan('pro'));
create policy market_read on public.niche_snapshots        for select to authenticated using (private.has_plan('pro'));
create policy market_read on public.game_signals           for select to authenticated using (private.has_plan('pro'));
create policy market_read on public.tiktok_videos          for select to authenticated using (private.has_plan('pro'));
create policy market_read on public.tiktok_video_snapshots for select to authenticated using (private.has_plan('pro'));
-- collector_runs : aucune politique => invisible côté client (admin via service_role).

-- Contenu de workspace : même schéma de politiques partout.
do $$
declare t text;
begin
  foreach t in array array['folders','notes','tags','tracked_games','idea_checks'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy ws_select on public.%I for select to authenticated using (private.can_read_ws(workspace_id))$p$, t);
    execute format($p$create policy ws_insert on public.%I for insert to authenticated with check (private.can_write_ws(workspace_id))$p$, t);
    execute format($p$create policy ws_update on public.%I for update to authenticated using (private.can_write_ws(workspace_id)) with check (private.can_write_ws(workspace_id))$p$, t);
    execute format($p$create policy ws_delete on public.%I for delete to authenticated using (private.can_write_ws(workspace_id))$p$, t);
  end loop;
end $$;
-- Le résultat d'un Idea Check est calculé par le serveur : le client ne peut pas le falsifier.
revoke insert, update on public.idea_checks from authenticated;
grant  insert (workspace_id, query, platforms) on public.idea_checks to authenticated;

-- Tâches : uniquement dans un workspace Studio.
grant select, insert, update, delete on public.tasks to authenticated;
create policy tasks_select on public.tasks for select to authenticated using (private.can_read_ws(workspace_id));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (private.can_write_ws(workspace_id) and private.is_studio_ws(workspace_id));
create policy tasks_update on public.tasks for update to authenticated
  using (private.can_write_ws(workspace_id)) with check (private.can_write_ws(workspace_id));
create policy tasks_delete on public.tasks for delete to authenticated using (private.can_write_ws(workspace_id));

-- Commentaires : tout membre (même viewer) peut commenter ; seul l'auteur modifie/supprime.
grant select, insert, update (body), delete on public.task_comments to authenticated;
create policy tc_select on public.task_comments for select to authenticated using (
  exists (select 1 from public.tasks t where t.id = task_id and private.can_read_ws(t.workspace_id)));
create policy tc_insert on public.task_comments for insert to authenticated with check (
  exists (select 1 from public.tasks t where t.id = task_id and private.can_read_ws(t.workspace_id)));
create policy tc_update on public.task_comments for update to authenticated
  using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy tc_delete on public.task_comments for delete to authenticated
  using (author_id = (select auth.uid()));

-- Tags de notes / références.
grant select, insert, delete on public.note_tags, public.note_refs to authenticated;
create policy nt_select on public.note_tags for select to authenticated using (
  exists (select 1 from public.notes n where n.id = note_id and private.can_read_ws(n.workspace_id)));
create policy nt_write on public.note_tags for insert to authenticated with check (
  exists (select 1 from public.notes n where n.id = note_id and private.can_write_ws(n.workspace_id)));
create policy nt_delete on public.note_tags for delete to authenticated using (
  exists (select 1 from public.notes n where n.id = note_id and private.can_write_ws(n.workspace_id)));
create policy nr_select on public.note_refs for select to authenticated using (
  exists (select 1 from public.notes n where n.id = note_id and private.can_read_ws(n.workspace_id)));
create policy nr_write on public.note_refs for insert to authenticated with check (
  exists (select 1 from public.notes n where n.id = note_id and private.can_write_ws(n.workspace_id)));
create policy nr_delete on public.note_refs for delete to authenticated using (
  exists (select 1 from public.notes n where n.id = note_id and private.can_write_ws(n.workspace_id)));

-- Journal d'activité : lecture par les membres, aucune écriture client.
grant select on public.activity_log to authenticated;
create policy al_read on public.activity_log for select to authenticated using (private.can_read_ws(workspace_id));

-- Alertes : personnelles. Alertes personnalisées réservées à Max+.
grant select, update (threshold, channel, enabled), delete on public.alert_rules to authenticated;
grant insert (user_id, kind, game_id, niche_id, threshold, channel, enabled) on public.alert_rules to authenticated;
create policy ar_select on public.alert_rules for select to authenticated using (user_id = (select auth.uid()));
create policy ar_insert on public.alert_rules for insert to authenticated
  with check (user_id = (select auth.uid()) and private.has_plan('max'));
create policy ar_update on public.alert_rules for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy ar_delete on public.alert_rules for delete to authenticated using (user_id = (select auth.uid()));

-- Notifications : lecture + marquer comme lu.
grant select, update (read_at) on public.notifications to authenticated;
create policy notif_select on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notif_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Tokens MCP : le client voit ses tokens (sans hash) et peut les révoquer.
-- La création passe par une route serveur (génération aléatoire + hachage).
grant select (id, label, token_prefix, scopes, created_at, last_used_at, expires_at, revoked_at),
      update (revoked_at) on public.mcp_tokens to authenticated;
create policy mcp_select on public.mcp_tokens for select to authenticated using (user_id = (select auth.uid()));
create policy mcp_revoke on public.mcp_tokens for update to authenticated
  using (user_id = (select auth.uid()) and revoked_at is null)
  with check (user_id = (select auth.uid()) and revoked_at is not null);

-- usage_counters : aucune politique => serveur uniquement.

-- =====================================================================
-- J. VUES UTILES (security_invoker => la RLS de l'appelant s'applique)
-- =====================================================================

create view public.game_latest with (security_invoker = true) as
select distinct on (s.game_id)
       s.game_id, s.captured_at, s.players, s.visits, s.favorites, s.likes, s.dislikes,
       s.reviews_total, s.reviews_positive, s.source
  from public.game_snapshots s
 order by s.game_id, s.captured_at desc;
grant select on public.game_latest to authenticated;

-- Historique RÉELLEMENT disponible par jeu (pour ne jamais prétendre plus).
create view public.game_history_coverage with (security_invoker = true) as
select game_id,
       min(captured_at) as first_snapshot,
       max(captured_at) as last_snapshot,
       count(*)         as snapshot_count,
       extract(epoch from max(captured_at) - min(captured_at)) / 3600.0 as hours_covered
  from public.game_snapshots group by game_id;
grant select on public.game_history_coverage to authenticated;
