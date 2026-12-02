"""Collecteur Roblox.
Sources (interfaces web publiques, non contractuelles — chaque échec est journalisé, rien n'est inventé) :
  - games.roblox.com/v1/games?universeIds=...        joueurs, visites, favoris, dates, créateur, genre
  - games.roblox.com/v1/games/votes?universeIds=...  likes / dislikes
  - thumbnails.roblox.com/v1/games/icons             icônes
  - apis.roblox.com/universes/v1/places/{id}/universe  placeId -> universeId
  - découverte : explore-api (page Discover) + recommandations par jeu (best effort)
"""
import logging
import uuid
from datetime import datetime, timezone
from .http import PoliteClient, find_key
from .seeds import ROBLOX_PLACE_IDS

log = logging.getLogger("trackly.roblox")
BATCH = 50


def _chunks(xs, n):
    for i in range(0, len(xs), n):
        yield xs[i:i + n]


def _ts(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None


def discover(http: PoliteClient, known: set[int], top_existing: list[int], limit: int) -> set[int]:
    found: set[int] = set()
    # 1) Page Discover de Roblox (non documentée : peut changer)
    sess = str(uuid.uuid4())
    data = http.get("https://apis.roblox.com/explore-api/v1/get-sorts", {"sessionId": sess, "device": "computer", "country": "all"})
    if data:
        found |= find_key(data, "universeId")
        # certaines sorts renvoient seulement un identifiant de liste : on tente leur contenu
        sort_ids = set()
        def walk(o):
            if isinstance(o, dict):
                if "sortId" in o and isinstance(o["sortId"], str):
                    sort_ids.add(o["sortId"])
                for v in o.values():
                    walk(v)
            elif isinstance(o, list):
                for v in o:
                    walk(v)
        walk(data)
        for sid in list(sort_ids)[:15]:
            c = http.get("https://apis.roblox.com/explore-api/v1/get-sort-content", {"sessionId": sess, "sortId": sid, "device": "computer", "country": "all"})
            if c:
                found |= find_key(c, "universeId")
    else:
        log.warning("explore-api indisponible : découverte par recommandations uniquement")
    # 2) Recommandations à partir des jeux déjà suivis les plus joués
    for uid in top_existing[:20]:
        r = http.get(f"https://games.roblox.com/v1/games/recommendations/game/{uid}", {"maxRows": 40})
        if r:
            found |= find_key(r, "universeId")
        if len(found - known) >= limit:
            break
    new = [u for u in found if u not in known]
    log.info("découverte Roblox : %d identifiants vus, %d nouveaux (plafond %d)", len(found), len(new), limit)
    return set(new[:limit])


def resolve_seed_places(http: PoliteClient, conn) -> set[int]:
    with conn.cursor() as c:
        c.execute("select root_place_id from public.games where platform = 'roblox' and root_place_id is not null")
        known_places = {int(r["root_place_id"]) for r in c.fetchall()}
    out = set()
    for pid in ROBLOX_PLACE_IDS:
        if pid in known_places:
            continue
        r = http.get(f"https://apis.roblox.com/universes/v1/places/{pid}/universe")
        if r and r.get("universeId"):
            out.add(int(r["universeId"]))
        else:
            log.info("placeId de départ %s non résolu (ignoré)", pid)
    return out


def collect(conn, run, max_new: int):
    http = PoliteClient(min_interval=0.8)
    captured_at = datetime.now(timezone.utc).replace(second=0, microsecond=0)

    with conn.cursor() as c:
        c.execute("""select g.external_id::bigint uid from public.games g left join public.game_metrics m on m.game_id = g.id
                     where g.platform = 'roblox' and g.is_active and g.external_id ~ '^[0-9]+$' order by m.players_now desc nulls last""")
        existing = [r["uid"] for r in c.fetchall()]
    known = set(existing)
    targets = set(existing) | resolve_seed_places(http, conn)
    targets |= discover(http, targets, existing, max_new)
    targets = sorted(targets)
    log.info("Roblox : %d jeux à relever", len(targets))

    for batch in _chunks(targets, BATCH):
        ids = ",".join(map(str, batch))
        details = http.get("https://games.roblox.com/v1/games", {"universeIds": ids})
        if not details or "data" not in details:
            run.failed += len(batch)
            continue
        votes = http.get("https://games.roblox.com/v1/games/votes", {"universeIds": ids}) or {}
        icons = http.get("https://thumbnails.roblox.com/v1/games/icons", {"universeIds": ids, "size": "150x150", "format": "Png", "isCircular": "false"}) or {}
        vmap = {v["id"]: v for v in votes.get("data", []) if isinstance(v, dict) and "id" in v}
        imap = {i["targetId"]: i.get("imageUrl") for i in icons.get("data", []) if isinstance(i, dict) and i.get("state") == "Completed"}
        returned = set()
        with conn.cursor() as c:
            for g in details["data"]:
                try:
                  with conn.transaction():  # savepoint : une fiche invalide n'annule pas le lot
                    uid = int(g["id"]); returned.add(uid)
                    creator = g.get("creator") or {}
                    upd = _ts(g.get("updated"))
                    c.execute("select id, source_updated_at from public.games where platform = 'roblox' and external_id = %s", (str(uid),))
                    prev = c.fetchone()
                    c.execute("""
                        insert into public.games (platform, external_id, root_place_id, name, description, creator_name, creator_external_id,
                                                  genre, thumbnail_url, source_created_at, source_updated_at, last_seen_at, is_active)
                        values ('roblox', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now(), true)
                        on conflict (platform, external_id) do update set
                          root_place_id = excluded.root_place_id, name = excluded.name, description = excluded.description,
                          creator_name = excluded.creator_name, creator_external_id = excluded.creator_external_id, genre = excluded.genre,
                          thumbnail_url = coalesce(excluded.thumbnail_url, public.games.thumbnail_url),
                          source_created_at = excluded.source_created_at, source_updated_at = excluded.source_updated_at,
                          last_seen_at = now(), is_active = true
                        returning id""",
                        (str(uid), str(g.get("rootPlaceId") or ""), (g.get("name") or "")[:200], (g.get("description") or "")[:4000],
                         creator.get("name"), str(creator.get("id") or ""), g.get("genre_l1") or g.get("genre"),
                         imap.get(uid), _ts(g.get("created")), upd))
                    gid = c.fetchone()["id"]
                    v = vmap.get(uid, {})
                    players = g.get("playing")
                    c.execute("""insert into public.game_snapshots (game_id, captured_at, players, visits, favorites, likes, dislikes, source)
                                 values (%s, %s, %s, %s, %s, %s, %s, 'roblox.games.v1') on conflict (game_id, captured_at) do nothing""",
                              (gid, captured_at, players, g.get("visits"), g.get("favoritedCount"), v.get("upVotes"), v.get("downVotes")))
                    if prev and upd and prev["source_updated_at"] and upd > prev["source_updated_at"]:
                        c.execute("""insert into public.game_updates (game_id, updated_at_source, players_at_update)
                                     values (%s, %s, %s) on conflict do nothing""", (gid, upd, players))
                  run.ok += 1
                except Exception as e:  # une fiche invalide ne bloque pas le lot
                    log.warning("jeu %s ignoré : %s", g.get("id"), e)
                    run.failed += 1
            # univers qui ne répondent plus (supprimés/privés) : désactivés, pas effacés
            missing = [str(u) for u in batch if u in known and u not in returned]
            if missing:
                c.execute("update public.games set is_active = false where platform = 'roblox' and external_id = any(%s)", (missing,))
        conn.commit()
    log.info("Roblox terminé : %d ok, %d échecs", run.ok, run.failed)
