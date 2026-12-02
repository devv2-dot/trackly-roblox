import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { Badge, Card, CardHeader, Empty, GameThumb, Growth, Note, PageHeader, PlanGate, Table, Td, Th, VerdictBadge } from "@/components/ui";
import { Pills } from "@/components/Tabs";
import { gamesWithMetrics } from "@/lib/queries";
import { date, num } from "@/lib/format";

export const metadata = { title: "Cross-Platform" };

export default async function CrossPlatform({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  const view = sp.view === "concepts" ? "concepts" : "games";
  const { supabase: db, plan } = await requireSession();
  const header = <PageHeader title="Cross-Platform" description="Les concepts qui marchent sur Steam, et ce qui existe (ou pas) sur Roblox." />;
  if (!plan) return <>{header}<PlanGate need="pro" feature="Cross-Platform" /></>;

  const { data: niches } = await db.from("latest_niche_snapshots").select("niche_id, platform, total_players, game_count, growth_7d, status, niches(name, slug)");
  const byNiche = new Map<string, { name: string; slug: string; steam?: (typeof niches & object)[number]; roblox?: (typeof niches & object)[number] }>();
  (niches ?? []).forEach((n) => {
    const ni = n.niches as unknown as { name: string; slug: string };
    const cur = byNiche.get(n.niche_id) ?? { name: ni.name, slug: ni.slug };
    cur[n.platform as "steam" | "roblox"] = n;
    byNiche.set(n.niche_id, cur);
  });

  return (
    <>
      {header}
      <div className="mb-4"><Pills param="view" active={view} base={{}} options={[{ v: "games", l: "Jeux Steam → potentiel Roblox" }, { v: "concepts", l: "Comparaison des concepts" }]} /></div>
      {view === "concepts" ? (
        <Card>
          {byNiche.size === 0 ? <Empty title="Pas encore de niche calculée" /> : (
            <Table>
              <thead><tr><Th>Concept</Th><Th right>Joueurs Steam</Th><Th right>Jeux Steam</Th><Th>Verdict Roblox</Th><Th right>Joueurs Roblox</Th><Th right>Jeux Roblox</Th><Th right>Roblox 7 j</Th></tr></thead>
              <tbody>{[...byNiche.values()].sort((a, b) => (b.steam?.total_players ?? 0) - (a.steam?.total_players ?? 0)).map((n) => (
                <tr key={n.slug} className="hover:bg-card-2">
                  <Td><Link href={`/explorer/niche/${n.slug}?platform=roblox`} className="font-medium hover:underline">{n.name}</Link></Td>
                  <Td right>{num(n.steam?.total_players)}</Td><Td right>{num(n.steam?.game_count)}</Td>
                  <Td>{n.roblox ? <VerdictBadge verdict={n.roblox.status} /> : <Badge tone="up">Aucun équivalent</Badge>}</Td>
                  <Td right>{num(n.roblox?.total_players)}</Td><Td right>{num(n.roblox?.game_count)}</Td><Td right><Growth value={n.roblox?.growth_7d} /></Td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
      ) : <SteamGames db={db} byNiche={byNiche} />}
      <div className="mt-4"><Note>Les correspondances Steam ↔ Roblox reposent sur les niches (mots-clés du titre, du genre et de la description). Aucune estimation de ventes ou de revenus n&apos;est affichée : Steam ne les publie pas.</Note></div>
    </>
  );
}

async function SteamGames({ db, byNiche }: { db: Awaited<ReturnType<typeof requireSession>>["supabase"]; byNiche: Map<string, { name: string; slug: string; roblox?: { total_players: number | null; game_count: number; status: string | null } | null }> }) {
  const { data: top } = await db.from("game_metrics").select("game_id").eq("platform", "steam").order("players_now", { ascending: false, nullsFirst: false }).limit(60);
  const ids = (top ?? []).map((t) => t.game_id);
  const gm = await gamesWithMetrics(db, ids);
  const { data: links } = await db.from("game_niches").select("game_id, niche_id").in("game_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  const nichesOf = (gid: string) => (links ?? []).filter((l) => l.game_id === gid).map((l) => byNiche.get(l.niche_id)).filter(Boolean);

  return (
    <Card>
      <CardHeader title="Jeux Steam populaires" sub="« Sans équivalent évident » = aucune niche Roblox correspondante avec au moins 3 jeux" />
      {ids.length === 0 ? <Empty title="Aucun jeu Steam collecté" /> : (
        <Table>
          <thead><tr><Th>Jeu Steam</Th><Th>Sortie</Th><Th right>Joueurs</Th><Th right>7 j</Th><Th right>Avis positifs</Th><Th>Concept</Th><Th>Côté Roblox</Th></tr></thead>
          <tbody>{ids.map((id) => {
            const e = gm.get(id); if (!e) return null;
            const { game: g, m } = e;
            const ns = nichesOf(id);
            const robloxGames = Math.max(0, ...ns.map((n) => n!.roblox?.game_count ?? 0));
            const pos = m?.reviews_total ? Math.round(((m.reviews_positive ?? 0) / m.reviews_total) * 100) : null;
            return (
              <tr key={id} className="hover:bg-card-2">
                <Td><Link href={`/games/${id}`} className="flex items-center gap-2"><GameThumb src={g.thumbnail_url} name={g.name} size={26} /><span className="max-w-[220px] truncate font-medium">{g.name}</span></Link></Td>
                <Td className="text-muted">{date(g.release_date)}</Td>
                <Td right>{num(m?.players_now)}</Td><Td right><Growth value={m?.growth_7d} /></Td>
                <Td right>{pos !== null ? `${pos} % (${num(m?.reviews_total)})` : "—"}</Td>
                <Td>{ns.length ? ns.map((n) => <Badge key={n!.slug} className="mr-1">{n!.name}</Badge>) : <span className="text-xs text-faint">non classé</span>}</Td>
                <Td>{ns.length === 0 ? <span className="text-xs text-faint">—</span> : robloxGames < 3 ? <Badge tone="up">Sans équivalent évident</Badge> :
                  <Link href={`/explorer/niche/${ns[0]!.slug}?platform=roblox`} className="text-xs text-muted hover:underline">{robloxGames} jeux · {num(ns[0]!.roblox?.total_players)} joueurs</Link>}</Td>
              </tr>
            );
          })}</tbody>
        </Table>
      )}
    </Card>
  );
}
