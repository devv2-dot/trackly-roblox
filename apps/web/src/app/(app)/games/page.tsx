import Link from "next/link";
import { Search, GitCompareArrows } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Card, CardHeader, Empty, GameThumb, Growth, PageHeader, PlanGate, PlatformBadge, Table, Td, Th, ButtonLink, Note } from "@/components/ui";
import { Tabs } from "@/components/Tabs";
import { gamesWithMetrics, GAME_COLS, type Game } from "@/lib/queries";
import { asPlatform, type Platform } from "@/lib/radar";
import { PlatformTabs } from "@/components/PlatformTabs";
import { ago, num, short } from "@/lib/format";

export const metadata = { title: "Game Tracker" };

type SP = { q?: string; creator?: string; tab?: string; platform?: string };

export default async function Games({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { supabase: db, plan, personalWorkspaceId, studioWorkspace } = await requireSession();
  const tab = ["tracked", "updates", "creators"].includes(sp.tab ?? "") ? sp.tab! : "search";
  const header = <PageHeader title="Game Tracker" description="Recherche un jeu, ouvre sa fiche, suis-le et compare-le à ses concurrents."
    actions={<ButtonLink href="/games/compare"><GitCompareArrows className="size-4" />Comparer</ButtonLink>} />;
  if (!plan) return <>{header}<PlanGate need="pro" feature="Game Tracker" /></>;

  return (
    <>
      {header}
      <Tabs active={tab} tabs={[
        { key: "search", label: "Recherche", href: "/games" },
        { key: "tracked", label: "Jeux suivis", href: "/games?tab=tracked" },
        { key: "updates", label: "Update Tracker", href: "/games?tab=updates" },
        { key: "creators", label: "Creator Tracker", href: "/games?tab=creators" },
      ]} />
      {tab === "search" && <SearchTab db={db} q={sp.q} creator={sp.creator} platform={asPlatform(sp.platform)} />}
      {tab === "tracked" && <TrackedTab db={db} wsIds={[personalWorkspaceId, studioWorkspace?.id].filter(Boolean) as string[]} />}
      {tab === "updates" && <UpdatesTab db={db} wsIds={[personalWorkspaceId, studioWorkspace?.id].filter(Boolean) as string[]} />}
      {tab === "creators" && <CreatorsTab db={db} />}
    </>
  );
}

type DB = Awaited<ReturnType<typeof requireSession>>["supabase"];

async function GameTable({ db, games }: { db: DB; games: Game[] }) {
  const gm = await gamesWithMetrics(db, games.map((g) => g.id));
  return (
    <Table>
      <thead><tr><Th>Jeu</Th><Th>Studio / créateur</Th><Th right>Joueurs</Th><Th right>24 h</Th><Th right>7 j</Th><Th right>Visites / avis</Th><Th>Dernière MAJ</Th></tr></thead>
      <tbody>{games.map((g) => {
        const m = gm.get(g.id)?.m;
        return (
          <tr key={g.id} className="hover:bg-card-2">
            <Td><Link href={`/games/${g.id}`} className="flex items-center gap-2.5"><GameThumb src={g.thumbnail_url} name={g.name} size={30} /><span className="max-w-[260px] truncate font-medium">{g.name}</span><PlatformBadge platform={g.platform} /></Link></Td>
            <Td className="text-muted">{g.creator_name ? <Link href={`/games?platform=${g.platform}&creator=${encodeURIComponent(g.creator_name)}`} className="hover:underline">{g.creator_name}</Link> : "—"}</Td>
            <Td right>{num(m?.players_now)}</Td>
            <Td right><Growth value={m?.growth_24h} /></Td>
            <Td right><Growth value={m?.growth_7d} /></Td>
            <Td right>{g.platform === "roblox" ? short(m?.visits) : m?.reviews_total != null ? `${short(m.reviews_total)} avis` : "—"}</Td>
            <Td className="text-xs text-muted">{g.source_updated_at ? ago(g.source_updated_at) : "—"}</Td>
          </tr>
        );
      })}</tbody>
    </Table>
  );
}

async function SearchTab({ db, q, creator, platform }: { db: DB; q?: string; creator?: string; platform: Platform }) {
  const term = (q ?? "").trim().slice(0, 80);
  let query = db.from("games").select(GAME_COLS).eq("platform", platform);
  if (creator) query = query.eq("creator_name", creator);
  else if (term) query = query.ilike("name", `%${term.replace(/[%_\\]/g, (c) => "\\" + c)}%`);
  let games: Game[] = [];
  if (creator || term) {
    games = ((await query.limit(60)).data ?? []) as Game[];
  } else {
    const { data } = await db.from("game_metrics").select("game_id").eq("platform", platform).order("players_now", { ascending: false, nullsFirst: false }).limit(30);
    const ids = (data ?? []).map((d) => d.game_id);
    const { data: g } = await db.from("games").select(GAME_COLS).in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
    games = ids.map((id) => (g as Game[] | null)?.find((x) => x.id === id)).filter(Boolean) as Game[];
  }
  return (
    <>
      <form className="mb-4 flex flex-wrap gap-2">
        <PlatformTabs active={platform} base={{ ...(term ? { q: term } : {}) }} />
        <input type="hidden" name="platform" value={platform} />
        <div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-2.5 size-4 text-faint" /><input name="q" defaultValue={term} placeholder={`Nom du jeu ${platform === "roblox" ? "Roblox" : "Steam"}…`} className="input pl-9" /></div>
        <button className="rounded-lg border border-line px-4 text-sm hover:bg-card-2">Rechercher</button>
      </form>
      <Card>
        <CardHeader title={creator ? `Jeux de ${creator}` : term ? `Résultats pour « ${term} »` : `Les plus joués sur ${platform === "roblox" ? "Roblox" : "Steam"}`} />
        {games.length === 0 ? <Empty title="Aucun jeu trouvé">Trackly ne connaît que les jeux déjà collectés. Les nouveaux jeux sont découverts automatiquement à chaque collecte.</Empty> : <GameTable db={db} games={games} />}
      </Card>
    </>
  );
}

async function TrackedTab({ db, wsIds }: { db: DB; wsIds: string[] }) {
  const { data } = await db.from("tracked_games").select("game_id, workspace_id, added_at").in("workspace_id", wsIds).order("added_at", { ascending: false });
  const ids = [...new Set((data ?? []).map((d) => d.game_id))];
  const { data: games } = await db.from("games").select(GAME_COLS).in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  return (
    <Card>
      <CardHeader title="Jeux suivis" sub="Personnels et partagés avec ton Studio" />
      {ids.length === 0 ? <Empty title="Tu ne suis aucun jeu">Ouvre la fiche d&apos;un jeu et clique sur « Suivre ».</Empty> : <GameTable db={db} games={(games ?? []) as Game[]} />}
    </Card>
  );
}

async function UpdatesTab({ db, wsIds }: { db: DB; wsIds: string[] }) {
  const { data: tracked } = await db.from("tracked_games").select("game_id").in("workspace_id", wsIds);
  const ids = [...new Set((tracked ?? []).map((t) => t.game_id))];
  const { data: ups } = await db.from("game_updates").select("game_id, updated_at_source, detected_at, players_at_update")
    .in("game_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]).order("updated_at_source", { ascending: false }).limit(100);
  const gm = await gamesWithMetrics(db, [...new Set((ups ?? []).map((u) => u.game_id))]);
  return (
    <>
      <Card>
        <CardHeader title="Mises à jour de tes jeux suivis" sub="Détectées quand la date de mise à jour publiée par la plateforme change (Roblox)" />
        {(ups ?? []).length === 0 ? <Empty title="Aucune mise à jour détectée">Les mises à jour sont enregistrées à partir du moment où Trackly suit le jeu.</Empty> : (
          <Table>
            <thead><tr><Th>Jeu</Th><Th>Mise à jour publiée</Th><Th right>Joueurs à ce moment</Th><Th right>Joueurs maintenant</Th></tr></thead>
            <tbody>{(ups ?? []).map((u, i) => {
              const e = gm.get(u.game_id);
              return (
                <tr key={i}>
                  <Td><Link href={`/games/${u.game_id}`} className="hover:underline">{e?.game.name ?? "?"}</Link></Td>
                  <Td className="text-muted">{new Date(u.updated_at_source).toLocaleString("fr-FR")}</Td>
                  <Td right>{num(u.players_at_update)}</Td>
                  <Td right>{num(e?.m?.players_now)}</Td>
                </tr>
              );
            })}</tbody>
          </Table>
        )}
      </Card>
      <div className="mt-4"><Note>Steam ne publie pas de date de mise à jour dans ses API publiques : l&apos;Update Tracker couvre Roblox uniquement.</Note></div>
    </>
  );
}

async function CreatorsTab({ db }: { db: DB }) {
  const { data } = await db.from("games").select("creator_name, platform").not("creator_name", "is", null).limit(5000);
  const counts = new Map<string, { n: number; platform: string }>();
  (data ?? []).forEach((g) => counts.set(g.creator_name!, { n: (counts.get(g.creator_name!)?.n ?? 0) + 1, platform: g.platform }));
  const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 60);
  return (
    <Card>
      <CardHeader title="Créateurs et studios" sub="Classés par nombre de jeux présents dans Trackly" />
      {top.length === 0 ? <Empty title="Aucun créateur pour l'instant" /> : (
        <div className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-3">{top.map(([name, v]) => (
          <Link key={name} href={`/games?platform=${v.platform}&creator=${encodeURIComponent(name)}`} className="flex items-center justify-between bg-card px-4 py-3 text-sm hover:bg-card-2">
            <span className="truncate">{name}</span><span className="text-xs text-faint">{v.n} jeu{v.n > 1 ? "x" : ""}</span>
          </Link>
        ))}</div>
      )}
    </Card>
  );
}
