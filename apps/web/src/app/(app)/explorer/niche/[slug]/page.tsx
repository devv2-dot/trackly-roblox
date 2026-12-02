import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { Card, CardHeader, Empty, GameThumb, Growth, PageHeader, PlanGate, Stat, VerdictBadge, Note } from "@/components/ui";
import { Pills } from "@/components/Tabs";
import { PlayersChart } from "@/components/charts";
import { SaveToWorkspace } from "@/components/SaveToWorkspace";
import { date, num } from "@/lib/format";

type Trace = { verdict: { verdict: string; reason: string; inputs: Record<string, number | null> };
  leaders: { id: string; name: string; players: number; share: number | null; growth_7d: number | null; thumbnail_url: string | null }[];
  newest: { id: string; name: string; players: number | null; created: string }[] };

export default async function NichePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ platform?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const platform = sp.platform === "steam" ? "steam" : "roblox";
  const { supabase: db, plan, studioWorkspace } = await requireSession();
  if (!plan) return <PlanGate need="pro" feature="Explorer" />;

  const { data: niche } = await db.from("niches").select("*").eq("slug", slug).maybeSingle();
  if (!niche) notFound();
  const { data: snaps } = await db.from("niche_snapshots").select("captured_at, total_players, game_count, status, rule_trace, growth_7d, new_games_7d")
    .eq("niche_id", niche.id).eq("platform", platform).order("captured_at", { ascending: true }).limit(24 * 30);
  const last = snaps?.at(-1);
  const t = last?.rule_trace as Trace | undefined;

  return (
    <>
      <PageHeader title={niche.name} description={niche.description}
        actions={<SaveToWorkspace refType="niche" refId={niche.id} title={`Niche : ${niche.name}`} hasStudio={!!studioWorkspace} />} />
      <div className="mb-4 flex items-center justify-between">
        <Pills param="platform" active={platform} base={{}} options={[{ v: "roblox", l: "Roblox" }, { v: "steam", l: "Steam" }]} />
        <span className="text-xs text-faint">Mots-clés : {niche.keywords.join(", ")}</span>
      </div>
      {!last || !t ? <Card><Empty title="Pas encore de données pour cette niche sur cette plateforme" /></Card> : (<>
        <Card className="mb-4 p-5">
          <div className="flex flex-wrap items-center gap-3"><VerdictBadge verdict={last.status} className="text-sm" /><span className="text-sm">{t.verdict.reason}</span></div>
          <p className="mt-2 text-xs text-faint">Calculé le {new Date(last.captured_at).toLocaleString("fr-FR")} sur les jeux de la niche ayant au moins 50 joueurs.</p>
        </Card>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Jeux identifiés" value={num(last.game_count)} />
          <Stat label="Concurrents actifs" value={num(t.verdict.inputs.competitors)} hint="≥ 50 joueurs" />
          <Stat label="Joueurs" value={num(last.total_players)} />
          <Stat label="Évolution 7 j" value={<Growth value={last.growth_7d} />} />
          <Stat label="Nouveaux jeux (7 j)" value={num(last.new_games_7d)} />
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Joueurs dans la niche" sub={`${snaps!.length} relevés`} />
            <div className="p-4"><PlayersChart points={snaps!.map((s) => ({ t: s.captured_at, players: s.total_players }))} /></div>
          </Card>
          <Card>
            <CardHeader title="Répartition du marché" />
            <ul className="space-y-2.5 p-4">{t.leaders.map((l) => (
              <li key={l.id}>
                <div className="flex justify-between text-xs"><Link href={`/games/${l.id}`} className="truncate hover:underline">{l.name}</Link><span className="tnum text-muted">{l.share != null ? `${Math.round(l.share * 100)} %` : "—"}</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-card-2"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (l.share ?? 0) * 100)}%` }} /></div>
              </li>
            ))}</ul>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader title="Jeux leaders" />
            <ul>{t.leaders.map((l, i) => (
              <li key={l.id}><Link href={`/games/${l.id}`} className="flex items-center gap-3 border-b border-line/60 px-4 py-2.5 last:border-0 hover:bg-card-2">
                <span className="w-5 text-xs text-faint">{i + 1}</span><GameThumb src={l.thumbnail_url} name={l.name} size={28} />
                <span className="flex-1 truncate text-sm">{l.name}</span><span className="tnum text-sm">{num(l.players)}</span><span className="w-16 text-right text-sm"><Growth value={l.growth_7d} /></span>
              </Link></li>
            ))}</ul>
          </Card>
          <Card>
            <CardHeader title="Nouveaux jeux (60 j)" />
            {t.newest.length === 0 ? <Empty title="Aucun nouveau jeu" /> : (
              <ul>{t.newest.map((n) => (
                <li key={n.id}><Link href={`/games/${n.id}`} className="flex justify-between gap-2 border-b border-line/60 px-4 py-2 text-sm last:border-0 hover:bg-card-2"><span className="truncate">{n.name}</span><span className="shrink-0 text-xs text-faint">{date(n.created)}</span></Link></li>
              ))}</ul>
            )}
          </Card>
        </div>
        <div className="mt-4"><Note>Niveau de concurrence : indice HHI {t.verdict.inputs.hhi != null ? Number(t.verdict.inputs.hhi).toFixed(3) : "—"} (0 = très fragmenté, 1 = monopole). Classement des jeux par mots-clés : une niche peut contenir quelques faux positifs.</Note></div>
      </>)}
    </>
  );
}
