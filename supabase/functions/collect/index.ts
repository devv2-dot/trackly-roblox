// Trackly — collecte Roblox + Steam, exécutée dans Supabase (Edge Function).
// Déclenchée toutes les 30 min par pg_cron (migration 0005). Protégée par un jeton stocké dans Vault.
// Aucune donnée n'est inventée : une valeur indisponible reste NULL, chaque échec est compté.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const UA = "TracklyCollector/1.0 (market research)";
const ROBLOX_SEED_PLACES = [920587237, 2753915549, 4924922222, 8737899170, 6516141723, 142823291, 1962086868, 286090429,
  606849621, 189707, 1537690962, 735030788, 6872265039, 2788229376, 4623386862, 192800, 69184822, 15101393044,
  16732694052, 13772394625, 126884695634066, 109983668079237, 79546208627805, 116495829188952];
const STEAM_SEEDS = [730, 570, 578080, 1172470, 252490, 271590, 1086940, 105600, 413150, 892970, 1623730, 553850,
  2358720, 1145360, 945360, 381210, 1966720, 2073850, 3241660, 2246340];
const MAX_NEW_ROBLOX = 150, MAX_NEW_STEAM = 20, STEAM_PLAYER_CALLS = 250, STEAM_REVIEW_CALLS = 30;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, tries = 3): Promise<any> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
      if (r.status === 429 || r.status >= 500) { await sleep(2000 * (i + 1)); continue; }
      if (!r.ok) return null;
      return await r.json();
    } catch { await sleep(1000 * (i + 1)); }
  }
  return null;
}

function findKey(obj: any, key: string, out = new Set<number>()): Set<number> {
  if (Array.isArray(obj)) obj.forEach((v) => findKey(v, key, out));
  else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (k === key && (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v)))) out.add(Number(v));
      else findKey(v, key, out);
    }
  }
  return out;
}
function findFirst(obj: any, key: string): any {
  if (Array.isArray(obj)) { for (const v of obj) { const r = findFirst(v, key); if (r !== undefined) return r; } }
  else if (obj && typeof obj === "object") {
    if (key in obj) return obj[key];
    for (const v of Object.values(obj)) { const r = findFirst(v, key); if (r !== undefined) return r; }
  }
  return undefined;
}
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

async function startRun(name: string) {
  const { data } = await db.from("collector_runs").insert({ collector: name }).select("id").single();
  return data!.id as number;
}
async function endRun(id: number, ok: number, failed: number, error?: string) {
  await db.from("collector_runs").update({
    finished_at: new Date().toISOString(), status: error ? "error" : failed ? "partial" : "ok",
    items_ok: ok, items_failed: failed, error: error?.slice(0, 1000) ?? null,
  }).eq("id", id);
}

async function allRows(table: string, cols: string, filter: (q: any) => any) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await filter(db.from(table).select(cols)).range(from, from + 999);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// ------------------------------------------------------------------ ROBLOX
async function collectRoblox(log: string[]) {
  const runId = await startRun("roblox");
  let ok = 0, failed = 0;
  try {
    const capturedAt = new Date(); capturedAt.setUTCSeconds(0, 0);
    const existing = await allRows("games", "id, external_id, root_place_id, source_updated_at", (q) => q.eq("platform", "roblox").eq("is_active", true));
    const known = new Set(existing.map((g) => Number(g.external_id)));
    const knownPlaces = new Set(existing.map((g) => Number(g.root_place_id)));
    const prevUpdated = new Map(existing.map((g) => [String(g.external_id), g.source_updated_at as string | null]));

    const targets = new Set(known);
    // graines : placeId -> universeId
    for (const pid of ROBLOX_SEED_PLACES.filter((p) => !knownPlaces.has(p))) {
      const r = await getJson(`https://apis.roblox.com/universes/v1/places/${pid}/universe`);
      if (r?.universeId) targets.add(Number(r.universeId)); else log.push(`seed ${pid} non résolu`);
    }
    // découverte (best effort)
    const found = new Set<number>();
    const sid = crypto.randomUUID();
    const sorts = await getJson(`https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${sid}&device=computer&country=all`);
    if (sorts) {
      findKey(sorts, "universeId", found);
      const sortIds = new Set<string>();
      const walk = (o: any) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (typeof o.sortId === "string") sortIds.add(o.sortId); Object.values(o).forEach(walk); } };
      walk(sorts);
      for (const s of [...sortIds].slice(0, 12)) {
        const c = await getJson(`https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=${sid}&sortId=${encodeURIComponent(s)}&device=computer&country=all`);
        if (c) findKey(c, "universeId", found);
      }
    } else log.push("explore-api indisponible");
    const { data: top } = await db.from("game_metrics").select("game_id, games!inner(external_id)").eq("platform", "roblox").order("players_now", { ascending: false, nullsFirst: false }).limit(10);
    for (const t of top ?? []) {
      const r = await getJson(`https://games.roblox.com/v1/games/recommendations/game/${(t as any).games.external_id}?maxRows=40`);
      if (r) findKey(r, "universeId", found);
    }
    let added = 0;
    for (const u of found) { if (!targets.has(u) && added < MAX_NEW_ROBLOX) { targets.add(u); added++; } }
    log.push(`roblox: ${targets.size} jeux (${added} découverts)`);

    for (const batch of chunks([...targets], 50)) {
      const ids = batch.join(",");
      const [details, votes, icons] = await Promise.all([
        getJson(`https://games.roblox.com/v1/games?universeIds=${ids}`),
        getJson(`https://games.roblox.com/v1/games/votes?universeIds=${ids}`),
        getJson(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${ids}&size=150x150&format=Png&isCircular=false`),
      ]);
      if (!details?.data) { failed += batch.length; continue; }
      const vmap = new Map<number, any>((votes?.data ?? []).map((v: any) => [v.id, v]));
      const imap = new Map<number, string>((icons?.data ?? []).filter((i: any) => i.state === "Completed").map((i: any) => [i.targetId, i.imageUrl]));
      const rows = details.data.filter((g: any) => Number.isFinite(Number(g.id)) && typeof g.name === "string").map((g: any) => ({
        platform: "roblox", external_id: String(g.id), root_place_id: g.rootPlaceId ? String(g.rootPlaceId) : null,
        name: g.name.slice(0, 200), description: (g.description ?? "").slice(0, 4000),
        creator_name: g.creator?.name ?? null, creator_external_id: g.creator?.id ? String(g.creator.id) : null,
        genre: g.genre_l1 ?? g.genre ?? null, thumbnail_url: imap.get(Number(g.id)) ?? null,
        source_created_at: g.created ?? null, source_updated_at: g.updated ?? null,
        last_seen_at: new Date().toISOString(), is_active: true,
      }));
      const { data: saved, error } = await db.from("games").upsert(rows, { onConflict: "platform,external_id" }).select("id, external_id");
      if (error || !saved) { failed += batch.length; log.push(`upsert roblox: ${error?.message}`); continue; }
      const idOf = new Map(saved.map((s: any) => [s.external_id, s.id]));
      const snaps: any[] = [], updates: any[] = [];
      for (const g of details.data) {
        const gid = idOf.get(String(g.id)); if (!gid) { failed++; continue; }
        const v = vmap.get(Number(g.id)) ?? {};
        snaps.push({ game_id: gid, captured_at: capturedAt.toISOString(), players: numOrNull(g.playing), visits: numOrNull(g.visits),
          favorites: numOrNull(g.favoritedCount), likes: numOrNull(v.upVotes), dislikes: numOrNull(v.downVotes), source: "roblox.games.v1" });
        const prev = prevUpdated.get(String(g.id));
        if (prev && g.updated && new Date(g.updated) > new Date(prev)) updates.push({ game_id: gid, updated_at_source: g.updated, players_at_update: numOrNull(g.playing) });
        ok++;
      }
      await db.from("game_snapshots").upsert(snaps, { onConflict: "game_id,captured_at", ignoreDuplicates: true });
      if (updates.length) await db.from("game_updates").upsert(updates, { onConflict: "game_id,updated_at_source", ignoreDuplicates: true });
      const returned = new Set(details.data.map((g: any) => Number(g.id)));
      const gone = batch.filter((u) => known.has(u) && !returned.has(u)).map(String);
      if (gone.length) await db.from("games").update({ is_active: false }).eq("platform", "roblox").in("external_id", gone);
      await sleep(300);
    }
    await endRun(runId, ok, failed);
  } catch (e) {
    await endRun(runId, ok, failed, String(e));
    log.push(`roblox erreur: ${e}`);
  }
}

// ------------------------------------------------------------------ STEAM
function parseRelease(s?: string): string | null {
  if (!s) return null;
  const d = new Date(s.replace(/(\d+) (\w+), (\d{4})/, "$2 $1, $3"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

async function collectSteam(log: string[]) {
  const runId = await startRun("steam");
  let ok = 0, failed = 0;
  try {
    const capturedAt = new Date(); capturedAt.setUTCSeconds(0, 0);
    const charts = await getJson("https://api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1/");
    const ranks: any[] = Array.isArray(findFirst(charts, "ranks")) ? findFirst(charts, "ranks") : [];
    const ranked = new Map<number, number>(ranks.filter((r) => r?.appid).map((r) => [Number(r.appid), r.concurrent_in_game]));
    if (!ranks.length) log.push("classement Steam indisponible");

    const existing = await allRows("games", "id, external_id", (q) => q.eq("platform", "steam").eq("is_active", true));
    const idOf = new Map(existing.map((g) => [Number(g.external_id), g.id as string]));
    const newIds = [...new Set([...STEAM_SEEDS, ...ranked.keys()])].filter((a) => !idOf.has(a)).slice(0, MAX_NEW_STEAM);
    for (const appid of newIds) {
      const d = await getJson(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=english&cc=us`);
      const e = d?.[String(appid)];
      if (!e?.success || e.data?.type !== "game") { await sleep(1500); continue; }
      const g = e.data;
      const { data: row } = await db.from("games").upsert({
        platform: "steam", external_id: String(appid), name: String(g.name ?? "").slice(0, 200),
        description: String(g.short_description ?? "").slice(0, 4000),
        creator_name: (g.developers ?? []).join(", ").slice(0, 200) || null,
        genre: (g.genres ?? []).map((x: any) => x.description).join(", ").slice(0, 200) || null,
        thumbnail_url: g.header_image ?? null, release_date: parseRelease(g.release_date?.date),
      }, { onConflict: "platform,external_id" }).select("id").single();
      if (row) idOf.set(appid, row.id);
      await sleep(1500);
    }

    // avis : jeux sans avis récent en priorité
    const { data: noRev } = await db.from("game_metrics").select("game_id").eq("platform", "steam").is("reviews_total", null).limit(STEAM_REVIEW_CALLS);
    const reviewTargets = new Set((noRev ?? []).map((r: any) => r.game_id as string));
    if (reviewTargets.size < STEAM_REVIEW_CALLS) {
      for (const id of [...idOf.values()].sort(() => Math.random() - 0.5)) { if (reviewTargets.size >= STEAM_REVIEW_CALLS) break; reviewTargets.add(id); }
    }

    let playerCalls = 0;
    const snaps: any[] = [];
    for (const group of chunks([...idOf.entries()], 10)) {
      await Promise.all(group.map(async ([appid, gid]) => {
        let players: number | null = numOrNull(ranked.get(appid));
        let source = "steam.charts";
        if (players === null && playerCalls < STEAM_PLAYER_CALLS) {
          playerCalls++;
          const r = await getJson(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appid}`, 2);
          players = r?.response?.result === 1 ? numOrNull(r.response.player_count) : null;
          source = "steam.GetNumberOfCurrentPlayers";
        }
        let total: number | null = null, positive: number | null = null;
        if (reviewTargets.has(gid)) {
          const rv = await getJson(`https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?appid=${appid}&num_per_page=0&language=all&purchase_type=all&filter=recent`, 2);
          total = numOrNull(findFirst(rv, "total_reviews")); positive = numOrNull(findFirst(rv, "total_positive"));
        }
        if (players === null && total === null) { failed++; return; }
        snaps.push({ game_id: gid, captured_at: capturedAt.toISOString(), players, reviews_total: total, reviews_positive: positive, source });
        ok++;
      }));
    }
    for (const c of chunks(snaps, 500)) await db.from("game_snapshots").upsert(c, { onConflict: "game_id,captured_at", ignoreDuplicates: true });
    log.push(`steam: ${idOf.size} jeux, ${newIds.length} nouveaux tentés`);
    await endRun(runId, ok, failed);
  } catch (e) {
    await endRun(runId, ok, failed, String(e));
    log.push(`steam erreur: ${e}`);
  }
}

// ------------------------------------------------------------------ E-MAILS D'ALERTE (Resend, depuis ton domaine)
function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
}
async function sendAlertEmails(log: string[]) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("EMAIL_FROM");
  const site = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
  const { data: pending } = await db.from("notifications").select("id, user_id, body, link").eq("email_status", "pending").limit(50);
  if (!pending?.length) return;
  if (!key || !from || !site) {
    await db.from("notifications").update({ email_status: "skipped" }).in("id", pending.map((n: any) => n.id));
    log.push(`${pending.length} e-mail(s) d'alerte ignoré(s) : RESEND_API_KEY / EMAIL_FROM / SITE_URL non configurés`);
    return;
  }
  for (const n of pending) {
    const { data: u } = await db.auth.admin.getUserById(n.user_id);
    const to = u?.user?.email;
    let status = "failed";
    if (to) {
      const link = site + (typeof n.link === "string" && n.link.startsWith("/") ? n.link : "/dashboard");
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject: "Alerte Trackly",
          html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111"><p>${esc(n.body ?? "")}</p><p><a href="${esc(link)}">Ouvrir dans Trackly</a></p><p style="color:#888;font-size:12px">Gère tes alertes dans Settings &gt; Alertes.</p></div>` }),
      }).catch(() => null);
      status = r && r.ok ? "sent" : "failed";
    }
    await db.from("notifications").update({ email_status: status }).eq("id", n.id);
  }
}

Deno.serve(async (req: Request) => {
  const token = req.headers.get("x-collect-token") ?? "";
  const { data: valid } = await db.rpc("check_collect_token", { p_token: token });
  if (!valid) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });

  const log: string[] = [];
  const t0 = Date.now();
  await Promise.all([collectRoblox(log), collectSteam(log)]);
  const { data: calc, error } = await db.rpc("run_after_collect");
  if (error) log.push(`calculs: ${error.message}`);
  await sendAlertEmails(log).catch((e) => log.push(`e-mails: ${e}`));
  return new Response(JSON.stringify({ ok: true, seconds: Math.round((Date.now() - t0) / 1000), calc, log }), {
    headers: { "Content-Type": "application/json" },
  });
});
