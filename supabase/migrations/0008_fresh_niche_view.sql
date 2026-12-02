-- =====================================================================
-- TRACKLY — Migration 0008 : n'afficher que les calculs de niche récents (3 h)
-- =====================================================================
create or replace view public.latest_niche_snapshots with (security_invoker = true) as
select distinct on (ns.niche_id, ns.platform) ns.*
  from public.niche_snapshots ns
 where ns.captured_at > now() - interval '3 hours'
 order by ns.niche_id, ns.platform, ns.captured_at desc;
grant select on public.latest_niche_snapshots to authenticated;
