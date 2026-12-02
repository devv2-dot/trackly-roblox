import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ro } from "./db.js";

const platform = z.enum(["roblox", "steam"]).optional().describe("Plateforme ; vide = toutes");
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "UUID invalide");

async function meta() {
  const [r] = await ro<{ last: string | null }>(`select max(finished_at) last from public.collector_runs where status in ('ok','partial')`);
  return {
    source: "Trackly — relevés collectés par Trackly (Roblox : interfaces web publiques ; Steam : Steam Web API)",
    last_collect: r?.last ?? null,
    notes: "null = donnée indisponible ou historique insuffisant. Ne jamais l'interpréter comme 0. Aucune estimation de revenus.",
  };
}
const out = async (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify({ data, meta: await meta() }, null, 1) }] });

const GAME_FIELDS = `g.id, g.platform, g.name, g.creator_name, g.genre, g.external_id,
  coalesce(g.source_created_at, g.release_date::timestamptz) created_or_released, g.source_updated_at last_update, g.first_seen_at,
  m.players_now, m.peak_players peak_observed, m.growth_24h, m.growth_3d, m.growth_7d, m.growth_since_first,
  m.visits, m.favorites, m.likes, m.dislikes, m.reviews_total, m.reviews_positive, m.history_hours, m.snapshot_count, m.last_snapshot`;

export function registerTools(server: McpServer) {
  server.registerTool("search_games", {
    title: "Rechercher des jeux",
    description: "Recherche des jeux Roblox/Steam suivis par Trackly selon des critères (nom, joueurs min/max, ancienneté, statut de signal).",
    inputSchema: {
      query: z.string().max(80).optional().describe("Texte à chercher dans le nom"),
      platform,
      min_players: z.number().int().min(0).optional(),
      max_players: z.number().int().min(0).optional(),
      created_within_days: z.number().int().min(1).max(3650).optional().describe("Jeux créés/sortis il y a moins de N jours"),
      status: z.enum(["breakout", "rising", "watching"]).optional(),
      sort: z.enum(["players", "growth_24h", "growth_7d", "newest"]).default("players"),
      limit: z.number().int().min(1).max(50).default(20),
    },
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const order = { players: "m.players_now desc nulls last", growth_24h: "m.growth_24h desc nulls last", growth_7d: "m.growth_7d desc nulls last", newest: "created_or_released desc nulls last" }[a.sort];
    const rows = await ro(`
      select ${GAME_FIELDS}, s.status signal_status, s.score signal_score
        from public.games g left join public.game_metrics m on m.game_id = g.id
        left join public.latest_signals s on s.game_id = g.id
       where ($1::text is null or g.name ilike '%' || $1 || '%')
         and ($2::public.platform is null or g.platform = $2)
         and ($3::int is null or m.players_now >= $3) and ($4::int is null or m.players_now <= $4)
         and ($5::int is null or coalesce(g.source_created_at, g.release_date::timestamptz) > now() - make_interval(days => $5))
         and ($6::public.signal_status is null or s.status = $6)
       order by ${order} limit $7`,
      [a.query ?? null, a.platform ?? null, a.min_players ?? null, a.max_players ?? null, a.created_within_days ?? null, a.status ?? null, a.limit]);
    return out(rows);
  });

  server.registerTool("search_niches", {
    title: "Rechercher des niches",
    description: "Liste les niches de marché avec leur verdict (open, forming, heating, crowded, dominated, established), joueurs et croissance.",
    inputSchema: { query: z.string().max(60).optional(), platform, verdict: z.enum(["open", "forming", "heating", "crowded", "dominated", "established"]).optional() },
    annotations: { readOnlyHint: true },
  }, async (a) => out(await ro(`
      select n.slug, n.name, s.platform, s.status verdict, s.game_count, s.total_players, s.growth_7d, s.leader_share, s.new_games_7d,
             s.rule_trace->'verdict'->>'reason' verdict_reason, s.captured_at
        from public.latest_niche_snapshots s join public.niches n on n.id = s.niche_id
       where ($1::text is null or n.name ilike '%' || $1 || '%' or $1 = any(n.keywords))
         and ($2::public.platform is null or s.platform = $2) and ($3::public.market_status is null or s.status = $3)
       order by s.total_players desc nulls last`, [a.query ?? null, a.platform ?? null, a.verdict ?? null])));

  server.registerTool("get_niche_stats", {
    title: "Détails d'une niche",
    description: "Statistiques détaillées d'une niche : verdict et règles appliquées, leaders, parts de marché, nouveaux entrants, historique des joueurs.",
    inputSchema: { slug: z.string().regex(/^[a-z0-9-]{2,60}$/), platform: z.enum(["roblox", "steam"]).default("roblox") },
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const [cur] = await ro(`select n.name, n.description, n.keywords, s.* from public.latest_niche_snapshots s join public.niches n on n.id = s.niche_id
                             where n.slug = $1 and s.platform = $2`, [a.slug, a.platform]);
    if (!cur) return out({ error: "Niche inconnue ou pas encore calculée pour cette plateforme." });
    const history = await ro(`select date_trunc('day', captured_at) day, round(avg(total_players)) avg_players, max(game_count) games
                                from public.niche_snapshots where niche_id = $1 and platform = $2 group by 1 order by 1`, [cur.niche_id, a.platform]);
    return out({ ...cur, daily_history: history });
  });

  server.registerTool("get_game_stats", {
    title: "Statistiques d'un jeu",
    description: "Fiche complète d'un jeu : joueurs actuels, pic observé, croissances 24 h/3 j/7 j, visites, likes, avis, statut de signal, niches.",
    inputSchema: { game_id: uuid.optional(), name: z.string().max(80).optional(), platform },
    annotations: { readOnlyHint: true },
  }, async (a) => {
    if (!a.game_id && !a.name) return out({ error: "Fournis game_id ou name." });
    const rows = await ro(`
      select ${GAME_FIELDS}, s.status signal_status, s.score signal_score, s.explanation signal_explanation,
             (select json_agg(n.name) from public.game_niches gn join public.niches n on n.id = gn.niche_id where gn.game_id = g.id) niches
        from public.games g left join public.game_metrics m on m.game_id = g.id left join public.latest_signals s on s.game_id = g.id
       where ($1::uuid is not null and g.id = $1) or ($1::uuid is null and g.name ilike '%' || $2 || '%' and ($3::public.platform is null or g.platform = $3))
       order by m.players_now desc nulls last limit 5`, [a.game_id ?? null, a.name ?? null, a.platform ?? null]);
    return out(rows.length ? rows : { error: "Jeu introuvable dans Trackly." });
  });

  server.registerTool("compare_games", {
    title: "Comparer des jeux",
    description: "Compare 2 à 5 jeux sur les mêmes métriques (joueurs, croissances, visites, avis, historique disponible).",
    inputSchema: { game_ids: z.array(uuid).min(2).max(5) },
    annotations: { readOnlyHint: true },
  }, async (a) => out(await ro(`select ${GAME_FIELDS} from public.games g left join public.game_metrics m on m.game_id = g.id where g.id = any($1::uuid[])`, [a.game_ids])));

  server.registerTool("get_growth_history", {
    title: "Historique d'un jeu",
    description: "Historique des joueurs RÉELLEMENT collecté par Trackly (jamais extrapolé). Indique la couverture disponible.",
    inputSchema: { game_id: uuid, days: z.number().int().min(1).max(30).default(7), granularity: z.enum(["hour", "day"]).default("hour") },
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const points = await ro(`select date_trunc($3, captured_at) t, round(avg(players)) players, max(players) max_players, count(*) readings
                               from public.game_snapshots where game_id = $1 and captured_at > now() - make_interval(days => $2) and players is not null
                              group by 1 order by 1`, [a.game_id, a.days, a.granularity]);
    const [cov] = await ro(`select first_snapshot, last_snapshot, history_hours, snapshot_count from public.game_metrics where game_id = $1`, [a.game_id]);
    return out({ requested_days: a.days, coverage: cov ?? null,
      warning: cov && Number(cov.history_hours) < a.days * 24 ? `Trackly ne dispose que de ${Math.round(Number(cov.history_hours))} h d'historique pour ce jeu.` : null, points });
  });

  server.registerTool("find_new_trends", {
    title: "Tendances émergentes",
    description: "Jeux classés Breakout / Rising / Watching par Trackly (croissance relative au marché, âge, taille), avec l'explication du calcul.",
    inputSchema: { platform, status: z.enum(["breakout", "rising", "watching"]).optional(), max_age_days: z.number().int().min(1).max(3650).optional(), limit: z.number().int().min(1).max(50).default(20) },
    annotations: { readOnlyHint: true },
  }, async (a) => out(await ro(`
      select ${GAME_FIELDS}, s.status, s.score, s.explanation, s.data_points
        from public.latest_signals s join public.games g on g.id = s.game_id left join public.game_metrics m on m.game_id = g.id
       where ($1::public.platform is null or g.platform = $1) and ($2::public.signal_status is null or s.status = $2)
         and ($3::int is null or coalesce(g.source_created_at, g.release_date::timestamptz, g.first_seen_at) > now() - make_interval(days => $3))
       order by s.score desc limit $4`, [a.platform ?? null, a.status ?? null, a.max_age_days ?? null, a.limit])));

  server.registerTool("get_opportunities", {
    title: "Opportunités détectées",
    description: "Niches ouvertes, en formation ou qui chauffent, avec leurs meilleurs jeux émergents.",
    inputSchema: { platform: z.enum(["roblox", "steam"]).default("roblox") },
    annotations: { readOnlyHint: true },
  }, async (a) => out(await ro(`
      select n.slug, n.name, s.status verdict, s.rule_trace->'verdict'->>'reason' reason, s.total_players, s.growth_7d, s.game_count,
             (select json_agg(x) from (select g.name, sig.status, sig.score, m.players_now from public.game_niches gn
                join public.games g on g.id = gn.game_id join public.latest_signals sig on sig.game_id = g.id
                left join public.game_metrics m on m.game_id = g.id
               where gn.niche_id = n.id and g.platform = $1 order by sig.score desc limit 5) x) emerging_games
        from public.latest_niche_snapshots s join public.niches n on n.id = s.niche_id
       where s.platform = $1 and s.status in ('open', 'forming', 'heating')
       order by case s.status when 'heating' then 0 when 'forming' then 1 else 2 end, s.growth_7d desc nulls last`, [a.platform])));

  server.registerTool("steam_to_roblox", {
    title: "Concepts Steam → Roblox",
    description: "Concepts populaires sur Steam et leur situation sur Roblox (nombre de jeux, joueurs, verdict). Repère ceux sans équivalent évident.",
    inputSchema: { limit: z.number().int().min(1).max(40).default(20) },
    annotations: { readOnlyHint: true },
  }, async (a) => out(await ro(`
      select n.slug, n.name concept, st.total_players steam_players, st.game_count steam_games,
             rb.status roblox_verdict, rb.total_players roblox_players, rb.game_count roblox_games,
             coalesce(rb.game_count, 0) < 3 no_clear_roblox_equivalent,
             (select json_agg(x) from (select g.name, m.players_now, g.release_date from public.game_niches gn join public.games g on g.id = gn.game_id
                left join public.game_metrics m on m.game_id = g.id where gn.niche_id = n.id and g.platform = 'steam'
               order by m.players_now desc nulls last limit 3) x) top_steam_games
        from public.niches n
        join public.latest_niche_snapshots st on st.niche_id = n.id and st.platform = 'steam'
        left join public.latest_niche_snapshots rb on rb.niche_id = n.id and rb.platform = 'roblox'
       order by st.total_players desc nulls last limit $1`, [a.limit])));
}
