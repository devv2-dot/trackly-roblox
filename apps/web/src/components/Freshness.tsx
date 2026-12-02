import { ago } from "@/lib/format";
import { lastCollect } from "@/lib/queries";

export async function Freshness() {
  const c = await lastCollect();
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted">
      <span className={`size-1.5 rounded-full ${c.any ? "bg-up" : "bg-faint"}`} />
      {c.any ? <>Roblox {ago(c.roblox)} · Steam {ago(c.steam)}</> : "Aucune collecte pour l'instant"}
    </span>
  );
}
