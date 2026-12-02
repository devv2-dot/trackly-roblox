import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { Button, Card, CardHeader, Empty, cn } from "@/components/ui";
import { markRead } from "../actions";
import { ago } from "@/lib/format";

export const metadata = { title: "Notifications" };

export default async function Notifications() {
  const { supabase: db, unread } = await requireSession();
  const { data } = await db.from("notifications").select("id, title, body, link, read_at, created_at").order("created_at", { ascending: false }).limit(100);
  return (
    <Card>
      <CardHeader title="Notifications" sub={`${unread} non lue(s)`} action={unread > 0 && <form action={markRead}><Button className="px-2.5 py-1 text-xs">Tout marquer comme lu</Button></form>} />
      {(data ?? []).length === 0 ? <Empty title="Aucune notification" /> : (
        <ul>{(data ?? []).map((n) => (
          <li key={n.id} className={cn("flex items-start gap-3 border-b border-line/60 px-4 py-3 last:border-0", !n.read_at && "bg-accent/5")}>
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-accent")} />
            <div className="flex-1"><div className="text-sm">{n.link ? <Link href={n.link} className="hover:underline">{n.body ?? n.title}</Link> : n.body ?? n.title}</div><div className="text-xs text-faint">{ago(n.created_at)}</div></div>
            {!n.read_at && <form action={markRead}><input type="hidden" name="id" value={n.id} /><button className="text-xs text-muted hover:text-fg">Lu</button></form>}
          </li>
        ))}</ul>
      )}
    </Card>
  );
}
