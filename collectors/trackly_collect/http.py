"""Client HTTP poli : User-Agent identifiable, délai entre requêtes, gestion des 429."""
import time
import random
import logging
import httpx

log = logging.getLogger("trackly.http")
UA = "TracklyCollector/1.0 (+market research; contact: see site)"


class PoliteClient:
    def __init__(self, min_interval: float = 1.0):
        self.min_interval = min_interval
        self._last = 0.0
        self.client = httpx.Client(timeout=20, headers={"User-Agent": UA, "Accept": "application/json"}, follow_redirects=True)

    def get(self, url: str, params: dict | None = None, retries: int = 4):
        for attempt in range(retries):
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            try:
                r = self.client.get(url, params=params)
            except httpx.HTTPError as e:
                log.warning("réseau %s (%s), tentative %d", url, e, attempt + 1)
                time.sleep(2 ** attempt + random.random())
                continue
            if r.status_code == 429 or r.status_code >= 500:
                retry_after = r.headers.get("retry-after")
                delay = float(retry_after) if retry_after and retry_after.isdigit() else 5 * (attempt + 1)
                log.warning("%s -> HTTP %s, pause %.0fs", url, r.status_code, delay)
                time.sleep(min(delay, 120))
                continue
            if r.status_code != 200:
                log.info("%s -> HTTP %s", url, r.status_code)
                return None
            try:
                return r.json()
            except ValueError:
                return None
        return None

    def post_json(self, url: str, body: dict, headers: dict | None = None):
        try:
            return self.client.post(url, json=body, headers=headers or {})
        except httpx.HTTPError as e:
            log.warning("POST %s échoué: %s", url, e)
            return None


def find_key(obj, key: str, out: set | None = None) -> set:
    """Parcourt un JSON quelconque et récupère toutes les valeurs d'une clé (structures non documentées)."""
    out = set() if out is None else out
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k == key and isinstance(v, (int, str)) and str(v).isdigit():
                out.add(int(v))
            else:
                find_key(v, key, out)
    elif isinstance(obj, list):
        for v in obj:
            find_key(v, key, out)
    return out
