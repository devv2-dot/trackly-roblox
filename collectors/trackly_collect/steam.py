"""Collecteur Steam.
Sources :
  - api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1  (officielle, sans clé)
  - api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1 (classement public, découverte)
  - api.steampowered.com/IUserReviewsService/GetAppReviews/v1 (avis ; remplace store.../appreviews depuis le 22/10/2026)
  - store.steampowered.com/api/appdetails (fiche : nom, date, genres — non documentée, débit limité)
"""
import logging
import os
from datetime import datetime, timezone
from .http import PoliteClient
from .seeds import STEAM_APP_IDS

log = logging.getLogger("trackly.steam")
API = "https://api.steampowered.com"


def _release(s: str | None):
    if not s:
        return None
    for fmt in ("%d %b, %Y", "%b %d, %Y", "%d %B, %Y", "%B %d, %Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s.strip(), fmt).date()
        except ValueError:
            pass
    return None


def _find(obj, key):
    if isinstance(obj, dict):
        if key in obj:
            return obj[key]
        for v in obj.values():
            r = _find(v, key)
            if r is not None:
                return r
    elif isinstance(obj, list):
        for v in obj:
            r = _find(v, key)
            if r is not None:
                return r
    return None


def charts(http: PoliteClient) -> dict[int, int]:
    """appid -> joueurs actuels d'après le classement public de Steam (si disponible)."""
    out = {}
    data = http.get(f"{API}/ISteamChartsService/GetGamesByConcurrentPlayers/v1/")
    ranks = _find(data, "ranks") if data else None
    if isinstance(ranks, list):
        for r in ranks:
            if isinstance(r, dict) and r.get("appid"):
                out[int(r["appid"])] = r.get("concurrent_in_game")
    else:
        log.warning("classement Steam indisponible : seuls les jeux déjà suivis seront relevés")
    return out


def app_details(http: PoliteClient, appid: int):
    d = http.get("https://store.steampowered.com/api/appdetails", {"appids": appid, "l": "english", "cc": "us"})
    e = (d or {}).get(str(appid)) or {}
    if not e.get("success"):
        return None
    return e.get("data")


def collect(conn, run, max_new: int):
    key = os.environ.get("STEAM_API_KEY") or None
    api = PoliteClient(min_interval=0.35)
    store = PoliteClient(min_interval=1.6)   # ~180 requêtes / 5 min, sous la limite observée
    captured_at = datetime.now(timezone.utc).replace(second=0, microsecond=0)

    ranked = charts(api)
    with conn.cursor() as c:
        c.execute("select id, external_id::int appid from public.games where platform = 'steam' and is_active and external_id ~ '^[0-9]+$'")
        existing = {r["appid"]: r["id"] for r in c.fetchall()}
        c.execute("""select g.external_id::int appid, max(s.captured_at) last_rev from public.games g
                     join public.game_snapshots s on s.game_id = g.id and s.reviews_total is not null
                     where g.platform = 'steam' and g.external_id ~ '^[0-9]+$' group by g.external_id""")
        last_reviews = {r["appid"]: r["last_rev"] for r in c.fetchall()}

    new_ids = [a for a in list(STEAM_APP_IDS) + list(ranked.keys()) if a not in existing]
    new_ids = list(dict.fromkeys(new_ids))[:max_new]

    # Fiches des nouveaux jeux (uniquement type "game")
    for appid in new_ids:
        d = app_details(store, appid)
        if not d or d.get("type") != "game":
            continue
        with conn.cursor() as c:
            c.execute("""insert into public.games (platform, external_id, name, description, creator_name, genre, thumbnail_url, release_date)
                         values ('steam', %s, %s, %s, %s, %s, %s, %s)
                         on conflict (platform, external_id) do nothing returning id""",
                      (str(appid), (d.get("name") or "")[:200], (d.get("short_description") or "")[:4000],
                       ", ".join(d.get("developers") or [])[:200] or None,
                       ", ".join(g.get("description", "") for g in d.get("genres") or [])[:200] or None,
                       d.get("header_image"), _release((d.get("release_date") or {}).get("date"))))
            row = c.fetchone()
            if row:
                existing[appid] = row["id"]
        conn.commit()

    log.info("Steam : %d jeux à relever", len(existing))
    now = datetime.now(timezone.utc)
    review_budget = 120
    for appid, gid in existing.items():
        players = ranked.get(appid)
        source = "steam.charts"
        if players is None:
            r = api.get(f"{API}/ISteamUserStats/GetNumberOfCurrentPlayers/v1/", {"appid": appid})
            players = ((r or {}).get("response") or {}).get("player_count") if r and (r.get("response") or {}).get("result") == 1 else None
            source = "steam.GetNumberOfCurrentPlayers"
        total = positive = None
        lr = last_reviews.get(appid)
        if review_budget > 0 and (lr is None or (now - lr).total_seconds() > 6 * 3600):
            params = {"appid": appid, "num_per_page": 0, "language": "all", "purchase_type": "all", "filter": "all"}
            if key:
                params["key"] = key
            rv = api.get(f"{API}/IUserReviewsService/GetAppReviews/v1/", params)
            if rv:
                total, positive = _find(rv, "total_reviews"), _find(rv, "total_positive")
            review_budget -= 1
        if players is None and total is None:
            run.failed += 1
            continue
        with conn.cursor() as c:
            c.execute("""insert into public.game_snapshots (game_id, captured_at, players, reviews_total, reviews_positive, source)
                         values (%s, %s, %s, %s, %s, %s) on conflict (game_id, captured_at) do nothing""",
                      (gid, captured_at, players, total, positive, source))
            c.execute("update public.games set last_seen_at = now() where id = %s", (gid,))
        conn.commit()
        run.ok += 1
    log.info("Steam terminé : %d ok, %d échecs", run.ok, run.failed)
