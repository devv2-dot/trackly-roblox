"""Accès PostgreSQL (rôle propriétaire côté serveur uniquement)."""
import os
import psycopg
from psycopg.rows import dict_row


def connect():
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise SystemExit("DATABASE_URL manquante (voir collectors/.env.example)")
    return psycopg.connect(url, row_factory=dict_row, autocommit=False, prepare_threshold=None)


class Run:
    """Journalise une exécution dans collector_runs."""
    def __init__(self, conn, name: str):
        self.conn, self.name, self.ok, self.failed = conn, name, 0, 0

    def __enter__(self):
        with self.conn.cursor() as c:
            c.execute("insert into public.collector_runs (collector) values (%s) returning id", (self.name,))
            self.id = c.fetchone()["id"]
        self.conn.commit()
        return self

    def __exit__(self, exc_type, exc, tb):
        if exc:
            self.conn.rollback()
        status = "error" if exc else ("partial" if self.failed else "ok")
        with self.conn.cursor() as c:
            c.execute("update public.collector_runs set finished_at = now(), status = %s, items_ok = %s, items_failed = %s, error = %s where id = %s",
                      (status, self.ok, self.failed, (str(exc)[:1000] if exc else None), self.id))
        self.conn.commit()
        return False
