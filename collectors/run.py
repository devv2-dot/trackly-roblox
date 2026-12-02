"""Point d'entrée des collecteurs Trackly.

  python run.py            une collecte complète puis s'arrête (à mettre dans un cron)
  python run.py --loop     collecte en continu toutes les COLLECT_INTERVAL_MINUTES
  python run.py --only roblox
"""
import argparse
import logging
import os
import sys
import time
from dotenv import load_dotenv

load_dotenv()
from trackly_collect import db, roblox, steam, emails  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("trackly")


def once(only: str | None):
    conn = db.connect()
    try:
        if only in (None, "roblox"):
            try:
                with db.Run(conn, "roblox") as r:
                    roblox.collect(conn, r, int(os.environ.get("MAX_NEW_ROBLOX_PER_RUN", 300)))
            except Exception:
                log.exception("collecte Roblox en échec")
        if only in (None, "steam"):
            try:
                with db.Run(conn, "steam") as r:
                    steam.collect(conn, r, int(os.environ.get("MAX_NEW_STEAM_PER_RUN", 150)))
            except Exception:
                log.exception("collecte Steam en échec")
        with conn.cursor() as c:
            c.execute("select private.after_collect() res")
            log.info("calculs : %s", c.fetchone()["res"])
        conn.commit()
        emails.send_pending(conn)
    finally:
        conn.close()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--loop", action="store_true")
    p.add_argument("--only", choices=["roblox", "steam"])
    a = p.parse_args()
    if not a.loop:
        once(a.only)
        return
    interval = max(10, int(os.environ.get("COLLECT_INTERVAL_MINUTES", 30))) * 60
    while True:
        start = time.monotonic()
        try:
            once(a.only)
        except Exception:
            log.exception("collecte en échec")
        time.sleep(max(60, interval - (time.monotonic() - start)))


if __name__ == "__main__":
    sys.exit(main())
