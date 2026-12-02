-- =====================================================================
-- TRACKLY — Migration 0004 : durcissement suite à l'audit de sécurité Supabase
-- =====================================================================
create schema if not exists extensions;
alter extension citext set schema extensions;
alter function private.lock_workspace_id() set search_path = '';
alter function private.touch_updated_at() set search_path = '';
-- my_plan ne renvoie que le plan de l'appelant : passage en SECURITY INVOKER
alter function public.my_plan() security invoker;
-- collector_runs et usage_counters : RLS activée SANS politique = volontairement inaccessibles aux clients.
comment on table public.collector_runs is 'Serveur uniquement (aucune politique RLS volontairement).';
comment on table public.usage_counters is 'Serveur uniquement (aucune politique RLS volontairement).';
