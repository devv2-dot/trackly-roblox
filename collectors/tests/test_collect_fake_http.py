"""Test d'intégration des collecteurs contre une base PostgreSQL jetable.
Les réponses HTTP sont des FIXTURES au format des API Roblox/Steam (aucun appel réseau) :
on vérifie l'écriture en base, la gestion des valeurs manquantes et la détection de mises à jour."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from trackly_collect import db, roblox, steam, http as h

R_GAMES = {"data": [
    {"id": 111, "rootPlaceId": 9001, "name": "Fixture Tower Defense", "description": "a tower defense game", "creator": {"id": 5, "name": "FixtureStudio"},
     "playing": 1200, "visits": 50000, "favoritedCount": 300, "created": "2026-11-20T10:00:00Z", "updated": "2026-12-01T10:00:00Z", "genre": "Strategy"},
    {"id": 222, "rootPlaceId": 9002, "name": "Broken entry", "creator": None, "playing": "not-a-number", "visits": -5},
]}
R_VOTES = {"data": [{"id": 111, "upVotes": 90, "downVotes": 10}]}
R_ICONS = {"data": [{"targetId": 111, "state": "Completed", "imageUrl": "https://tr.rbxcdn.com/x.png"}]}
UPDATED = {"v": "2026-12-01T10:00:00Z"}

def fake_get(self, url, params=None, retries=4):
    if "explore-api" in url: return None            # découverte indisponible -> doit être toléré
    if "recommendations" in url: return {"games": [{"universeId": 333}]}
    if "/universes/v1/places/" in url: return None   # graines non résolues -> ignorées
    if url.endswith("/v1/games/votes"): return R_VOTES
    if url.endswith("/v1/games"):
        R_GAMES["data"][0]["updated"] = UPDATED["v"]; return R_GAMES
    if "thumbnails" in url: return R_ICONS
    if "GetGamesByConcurrentPlayers" in url: return {"response": {"ranks": [{"rank": 1, "appid": 730, "concurrent_in_game": 900000}]}}
    if "appdetails" in url:
        a = params["appids"]
        return {str(a): {"success": True, "data": {"type": "game", "name": f"Steam {a}", "short_description": "survival game",
                "developers": ["Dev"], "genres": [{"description": "Action"}], "release_date": {"date": "21 Aug, 2012"}, "header_image": "https://x"}}}
    if "GetNumberOfCurrentPlayers" in url: return {"response": {"player_count": 42, "result": 1}}
    if "GetAppReviews" in url: return {"response": {"query_summary": {"total_reviews": 1000, "total_positive": 900}}}
    return None

h.PoliteClient.get = fake_get
import trackly_collect.seeds as seeds
seeds.STEAM_APP_IDS[:] = [570]
steam.STEAM_APP_IDS = seeds.STEAM_APP_IDS

conn = db.connect()
with db.Run(conn, "roblox") as r: roblox.collect(conn, r, 10)
print("roblox run:", r.ok, "ok", r.failed, "failed")
with db.Run(conn, "steam") as r2: steam.collect(conn, r2, 10)
print("steam run:", r2.ok, "ok", r2.failed, "failed")
UPDATED["v"] = "2026-12-02T09:00:00Z"
import time; time.sleep(61)  # nouveau relevé à une autre minute
with db.Run(conn, "roblox") as r3: roblox.collect(conn, r3, 10)
with conn.cursor() as c:
    c.execute("select private.after_collect() res"); print("after_collect:", c.fetchone()["res"])
    c.execute("select g.name, m.players_now, m.likes, m.reviews_total, m.snapshot_count from public.game_metrics m join public.games g on g.id = m.game_id where g.external_id in ('111','570','730') order by g.name")
    for row in c.fetchall(): print(row)
    c.execute("select count(*) n from public.game_updates"); print("updates détectées:", c.fetchone()["n"])
    c.execute("select collector, status, items_ok, items_failed from public.collector_runs order by id"); print(c.fetchall())
conn.commit()
