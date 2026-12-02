import Link from "next/link";
import { Compass, Lightbulb, Gamepad2, GitCompareArrows, Folder, Bell, Rocket, Sparkles, Plug } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Card, CardHeader, Empty, GameThumb, Growth, PageHeader, PlanGate, SignalBadge, Stat, VerdictBadge } from "@/components/ui";
import { Freshness } from "@/components/Freshness";
import { GradeBadge } from "@/components/GradeBadge";
import { newGames, takingOff, type Platform } from "@/lib/radar";
import { ago, date, num, short } from "@/lib/format";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const { supabase: db, plan } = await requireSession();
  if (!plan) return (<><PageHeader title="Dashboard" description="Vue globale du marché Roblox et Steam." /><PlanGate need="pro" feature="Le radar de marché" /></>);

  const count = (p: Platform) => db.from("games").select("id", { count: "exact", head: true }).eq("platform", p);
  const [roblox, steam, allR, allS, newR, newS, nichesR, nichesS, notifs] = await Promise.all([
    count("roblox"), count("steam"),
    takingOff(db, "roblox", 300), takingOff(db, "steam", 300),
    newGames(db, "roblox", 6), newGames(db, "steam", 6),
    nichesFor(db, "roblox"), nichesFor(db, "steam"),
    db.from("notifications").select("id, body, title, link, created_at, read_at").order("created_at", { ascending: false }).limit(5),
  ]);

  const upR = allR.slice(0, 8), upS = allS.slice(0, 8);
  return (
    <>
      <PageHeader title="Dashboard" description="Ce qui décolle maintenant, plateforme par plateforme." actions={<Freshness />} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Jeux Roblox suivis" value={num(roblox.count)} />
        <Stat label="Jeux Steam suivis" value={num(steam.count)} />
        <Stat label="En hausse sur Roblox" value={num(allR.length)} hint="jeux avec un signal actif" />
        <Stat label="En hausse sur Steam" value={num(allS.length)} hint="jeux avec un signal actif" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <TakingOff platform="roblox" rows={upR} hint="Hausse des joueurs confirmée sur 3 relevés horaires, jeux de 1 000 à 200 000 joueurs" />
        <TakingOff platform="steam" rows={upS} hint="Avis ×2 en 7 jours, ou hausse des joueurs confirmée sur 3 relevés horaires" />
        <NewList platform="roblox" rows={newR} />
        <NewList platform="steam" rows={newS} />
        <NicheList platform="roblox" rows={nichesR} />
        <NicheList platform="steam" rows={nichesS} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Outils" />
          <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
            {[
              { href: "/explorer", icon: Compass, label: "Explorer les niches" },
              { href: "/idea-checker", icon: Lightbulb, label: "Tester une idée" },
              { href: "/games", icon: Gamepad2, label: "Analyser un jeu" },
              { href: "/cross-platform", icon: GitCompareArrows, label: "Steam → Roblox" },
              { href: "/workspace", icon: Folder, label: "Mon Workspace" },
              { href: "/settings/mcp", icon: Plug, label: "Connecter Claude" },
            ].map(({ href, icon: I, label }) => (
              <Link key={href} href={href} className="flex items-center gap-2.5 rounded-lg border border-line p-3 text-sm text-muted hover:border-line-2 hover:bg-card-2 hover:text-fg">
                <I className="size-4" strokeWidth={1.75} />{label}
              </Link>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Alertes" icon={<Bell className="size-4 text-muted" />} action={<Link href="/settings/alerts" className="text-xs text-muted hover:text-fg">Gérer</Link>} />
          {(notifs.data ?? []).length === 0 ? <Empty title="Aucune alerte">{plan === "pro" ? "Les alertes personnalisées sont incluses dans Max." : "Crée une alerte depuis la fiche d'un jeu."}</Empty> : (
            <ul>{(notifs.data ?? []).map((n) => (
              <li key={n.id} className="border-b border-line/60 px-4 py-2.5 last:border-0">
                <Link href={n.link ?? "/settings/notifications"} className="block text-sm hover:underline">{n.body ?? n.title}</Link>
                <div className="text-xs text-faint">{ago(n.created_at)}{!n.read_at && " · non lue"}</div>
              </li>
            ))}</ul>
          )}
        </Card>
      </div>
    </>
  );
}

type DB = Awaited<ReturnType<typeof requireSession>>["supabase"];
type Row = Awaited<ReturnType<typeof takingOff>>[number];

function TakingOff({ platform, rows, hint }: { platform: Platform; rows: Row[]; hint: string }) {
  return (
    <Card>
      <CardHeader title={`Décollent sur ${platform === "roblox" ? "Roblox" : "Steam"}`} icon={<Rocket className="size-4 text-accent-2" />} sub={hint}
        action={<Link href={`/explorer?platform=${platform}`} className="text-xs text-muted hover:text-fg">Tout voir →</Link>} />
      {rows.length === 0 ? (
        <Empty title="Aucun signal pour l'instant">Un signal demande au moins 4 relevés horaires consécutifs (environ 3 à 4 h après l&apos;ajout d&apos;un jeu). La collecte tourne toutes les 30 min.</Empty>
      ) : (
        <ul>{rows.map(({ s, game, m }) => (
          <li key={s.game_id}><Link href={`/games/${s.game_id}`} className="flex items-center gap-3 border-b border-line/60 px-4 py-2.5 last:border-0 hover:bg-card-2">
            <GameThumb src={game.thumbnail_url} name={game.name} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{game.name}</div>
              <div className="flex items-center gap-2 text-xs text-faint">{num(m?.players_now)} joueurs <GradeBadge hours={m?.history_hours} /></div>
            </div>
            <SignalBadge status={s.status} />
            <span className="w-16 text-right text-sm">{platform === "steam" && (s.explanation as { reviews_growth_7d?: number }).reviews_growth_7d != null
              ? <span className="tnum text-up">×{(1 + Number((s.explanation as { reviews_growth_7d: number }).reviews_growth_7d)).toFixed(1)}</span>
              : <Growth value={s.growth_24h ?? (s.explanation as { growth_3h?: number }).growth_3h} />}</span>
          </Link></li>
        ))}</ul>
      )}
    </Card>
  );
}

function NewList({ platform, rows }: { platform: Platform; rows: Awaited<ReturnType<typeof newGames>> }) {
  return (
    <Card>
      <CardHeader title={`Nouveautés ${platform === "roblox" ? "Roblox" : "Steam"}`} icon={<Sparkles className="size-4 text-muted" />}
        sub={platform === "roblox" ? "Créés il y a moins de 14 jours" : "Sortis il y a moins de 30 jours"}
        action={<Link href={`/explorer?tab=new&platform=${platform}`} className="text-xs text-muted hover:text-fg">Tout voir →</Link>} />
      {rows.length === 0 ? <Empty title="Aucun nouveau jeu détecté pour l'instant" /> : (
        <ul>{rows.map(({ game, m }) => (
          <li key={game.id}><Link href={`/games/${game.id}`} className="flex items-center gap-3 border-b border-line/60 px-4 py-2 last:border-0 hover:bg-card-2">
            <GameThumb src={game.thumbnail_url} name={game.name} size={28} />
            <span className="min-w-0 flex-1 truncate text-sm">{game.name}</span>
            <span className="tnum text-sm">{short(m?.players_now)}</span>
            <span className="w-24 text-right text-xs text-faint">{date(game.source_created_at ?? game.release_date)}</span>
          </Link></li>
        ))}</ul>
      )}
    </Card>
  );
}

async function nichesFor(db: DB, platform: Platform) {
  const { data } = await db.from("latest_niche_snapshots").select("niche_id, status, growth_7d, total_players, game_count, niches(name, slug)")
    .eq("platform", platform).gte("game_count", 2).order("total_players", { ascending: false, nullsFirst: false }).limit(6);
  return data ?? [];
}

function NicheList({ platform, rows }: { platform: Platform; rows: Awaited<ReturnType<typeof nichesFor>> }) {
  return (
    <Card>
      <CardHeader title={`Niches ${platform === "roblox" ? "Roblox" : "Steam"}`} sub="Les plus jouées, avec leur verdict"
        action={<Link href={`/explorer?tab=niches&platform=${platform}`} className="text-xs text-muted hover:text-fg">Tout voir →</Link>} />
      {rows.length === 0 ? <Empty title="Pas encore de niche calculée" /> : (
        <ul>{rows.map((n) => {
          const ni = n.niches as unknown as { name: string; slug: string };
          return (
            <li key={n.niche_id}><Link href={`/explorer/niche/${ni.slug}?platform=${platform}`} className="flex items-center justify-between gap-2 border-b border-line/60 px-4 py-2.5 last:border-0 hover:bg-card-2">
              <div className="min-w-0"><div className="truncate text-sm">{ni.name}</div><div className="text-xs text-faint">{n.game_count} jeux · {short(n.total_players)} joueurs</div></div>
              <div className="flex items-center gap-3"><span className="text-sm"><Growth value={n.growth_7d} /></span><VerdictBadge verdict={n.status} /></div>
            </Link></li>
          );
        })}</ul>
      )}
    </Card>
  );
}
