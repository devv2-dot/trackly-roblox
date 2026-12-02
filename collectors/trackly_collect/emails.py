"""Envoi des e-mails d'alerte en attente (Resend)."""
import html
import logging
import os
from .http import PoliteClient

log = logging.getLogger("trackly.email")


def send_pending(conn):
    key, sender = os.environ.get("RESEND_API_KEY"), os.environ.get("EMAIL_FROM")
    site = os.environ.get("SITE_URL", "http://localhost:3000").rstrip("/")
    with conn.cursor() as c:
        c.execute("""select n.id, n.body, n.link, u.email from public.notifications n join auth.users u on u.id = n.user_id
                     where n.email_status = 'pending' order by n.created_at limit 200""")
        rows = c.fetchall()
        if not rows:
            return
        if not key or not sender:
            c.execute("update public.notifications set email_status = 'skipped' where email_status = 'pending'")
            conn.commit()
            log.info("%d e-mails ignorés (RESEND_API_KEY non configurée)", len(rows))
            return
        http = PoliteClient(min_interval=0.25)
        for r in rows:
            link = site + (r["link"] or "/dashboard")
            res = http.post_json("https://api.resend.com/emails", {
                "from": sender, "to": r["email"], "subject": "Alerte Trackly",
                "html": f"<p>{html.escape(r['body'] or '')}</p><p><a href=\"{html.escape(link)}\">Ouvrir dans Trackly</a></p>"
                        f"<p style=\"color:#888;font-size:12px\">Gère tes alertes dans Settings &gt; Alertes.</p>",
            }, {"Authorization": f"Bearer {key}"})
            status = "sent" if res is not None and res.status_code in (200, 201) else "failed"
            c.execute("update public.notifications set email_status = %s where id = %s", (status, r["id"]))
        conn.commit()
