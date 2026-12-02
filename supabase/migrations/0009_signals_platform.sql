-- =====================================================================
-- TRACKLY — Migration 0009 : la plateforme est exposée dans latest_signals
-- (filtrage Roblox / Steam côté base, sans charger toute la liste des jeux)
-- =====================================================================
create or replace view public.latest_signals with (security_invoker = true) as
select distinct on (gs.game_id) gs.*, g.platform
  from public.game_signals gs join public.games g on g.id = gs.game_id
 where gs.computed_at > now() - interval '6 hours'
 order by gs.game_id, gs.computed_at desc;
grant select on public.latest_signals to authenticated;
