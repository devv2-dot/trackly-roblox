import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { Card, CardHeader, Empty, GameThumb, Growth, Note, PageHeader, PlanGate, PlatformBadge, Stat, VerdictBadge } from "@/components/ui";
import { IdeaForm } from "@/components/IdeaForm";
import { SaveToWorkspace } from "@/components/SaveToWorkspace";
import { BriefBox } from "@/components/BriefBox";
import { ideaBrief } from "@/lib/analysis";
import { ago, date, num } from "@/lib/format";

export const metadata = { title: "Idea Checker" };

type Result = {
  platform?: string; total_games: number; competitors: number; total_players: number; groups?: string[][]; min_match?: number;
  verdict?: { verdict: string; reason: string; inputs: Record<string, number | null> };
  leaders: { id: string; name: string; thumbnail_url: string | null; players: number; growth_7d: number | null; share: number | null }[];
  newest: { id: string; name: string; players: number | null; created: string }[];
  closest?: { id: string; name: string; players: number | null; match: number }[];
};

const EXPLAIN: Record<string, string> = {
  open: "Peu de concurrents établis : la place est libre. Vérifie qu'il y a une vraie demande (cherche des jeux proches qui marchent).",
  forming: "Le marché se construit : des jeux récents y prennent leur place. Bon moment pour arriver avec un angle différent.",
  heating: "La niche accélère et attire de nouveaux jeux. Opportunité réelle, mais la fenêtre se referme vite : il faut sortir rapidement.",
  crowded: "Beaucoup de jeux se partagent les joueurs. Il faudra une vraie différence (mécanique, thème, qualité) pour exister.",
  dominated: "Un leader écrase la niche. Le concurrencer frontalement est risqué : vise un sous-angle qu'il ne couvre pas.",
  established: "Marché stable tenu par des jeux anciens. Peu de dynamique, forte exigence de qualité.",
};

export default async function IdeaChecker({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const sp = await searchParams;
  const { supabase: db, plan, user, studioWorkspace } = await requireSession();
  const header = <PageHeader title="Idea Checker" description="Ton idée existe-t-elle déjà ? Trackly compare ton idée au NOM des jeux suivis (mots et synonymes), plateforme par plateforme." />;
  if (!plan) return <>{header}<PlanGate need="pro" feature="Idea Checker" /></>;

  const [{ data: current }, { data: history }] = await Promise.all([
    sp.id && /^[0-9a-f-]{36}$/i.test(sp.id) ? db.from("idea_checks").select("*").eq("id", sp.id).maybeSingle() : Promise.resolve({ data: null }),
    db.from("idea_checks").select("id, query, verdict, platforms, created_at").eq("created_by", user.id).order("created_at", { ascending: false }).limit(15),
  ]);
  const r = current?.result as Result | undefined;
  const platform = (current?.platforms?.[0] ?? "roblox") as "roblox" | "steam";

  return (
    <>
      {header}
      <Card className="mb-6 p-4"><IdeaForm defaultPlatform={platform} /></Card>
      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="min-w-0">
          {!current ? <Card><Empty title="Lance une analyse">Exemples : « Steal a Car », « Anime Tower Defense », « Fishing Simulator », « Realistic Ragdoll ».</Empty></Card> : !r?.verdict ? (
            <Card><Empty title="Ancienne analyse : relance-la pour avoir le nouveau format" /></Card>
          ) : (<>
            <Card className="mb-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-muted">« {current.query} » <PlatformBadge platform={platform} /></div>
                  <div className="mt-2 flex items-center gap-3"><VerdictBadge verdict={r.verdict.verdict} className="px-2.5 py-1 text-sm" /><span className="text-sm">{r.verdict.reason}</span></div>
                  <p className="mt-3 max-w-2xl text-sm text-muted">{EXPLAIN[r.verdict.verdict]}</p>
                </div>
                <SaveToWorkspace refType="idea_check" refId={current.id} title={`Idée : ${current.query}`} hasStudio={!!studioWorkspace} />
              </div>
            </Card>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Jeux au nom similaire" value={num(r.total_games)} />
              <Stat label="Concurrents actifs" value={num(r.competitors)} hint="≥ 50 joueurs" />
              <Stat label="Joueurs (concurrents)" value={num(r.total_players)} />
              <Stat label="Évolution 7 j" value={<Growth value={r.verdict.inputs.growth_7d} />} hint={r.verdict.inputs.growth_7d == null ? "historique < 7 j" : undefined} />
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader title="Jeux les plus proches de ton idée" sub="Par correspondance du nom, puis par joueurs" />
                {(r.closest ?? []).length === 0 ? <Empty title="Aucun jeu au nom proche">Personne ne semble encore avoir fait ce jeu sous ce nom.</Empty> : (
                  <ul>{(r.closest ?? []).map((c) => (
                    <li key={c.id}><Link href={`/games/${c.id}`} className="flex items-center gap-3 border-b border-line/60 px-4 py-2.5 last:border-0 hover:bg-card-2">
                      <span className="w-10 text-xs text-faint">{Math.round(c.match * 100)} %</span>
                      <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span><span className="tnum text-sm">{num(c.players)}</span>
                    </Link></li>
                  ))}</ul>
                )}
              </Card>
              <Card>
                <CardHeader title="Répartition des joueurs" sub="Concurrents actifs, par part de marché" />
                {r.leaders.length === 0 ? <Empty title="Aucun concurrent actif" /> : (
                  <ul>{r.leaders.map((l, i) => (
                    <li key={l.id}><Link href={`/games/${l.id}`} className="flex items-center gap-3 border-b border-line/60 px-4 py-2.5 last:border-0 hover:bg-card-2">
                      <GameThumb src={l.thumbnail_url} name={l.name} size={28} />
                      <div className="min-w-0 flex-1"><div className="truncate text-sm">{i === 0 && <span className="mr-1 text-xs text-warn">Leader</span>}{l.name}</div>
                        <div className="mt-1 h-1 rounded-full bg-card-2"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (l.share ?? 0) * 100)}%` }} /></div></div>
                      <div className="text-right"><div className="tnum text-sm">{num(l.players)}</div><div className="text-xs text-faint">{l.share != null ? `${Math.round(l.share * 100)} %` : ""}</div></div>
                    </Link></li>
                  ))}</ul>
                )}
              </Card>
              <Card className="lg:col-span-2">
                <CardHeader title="Nouveaux jeux similaires" sub="Créés ou sortis il y a moins de 60 jours" />
                {r.newest.length === 0 ? <Empty title="Aucun nouvel entrant récent" /> : (
                  <ul className="grid sm:grid-cols-2">{r.newest.map((n) => (
                    <li key={n.id}><Link href={`/games/${n.id}`} className="flex items-center justify-between gap-2 border-b border-line/60 px-4 py-2.5 text-sm hover:bg-card-2">
                      <span className="truncate">{n.name}</span><span className="shrink-0 text-xs text-faint">{num(n.players)} j. · {date(n.created)}</span></Link></li>
                  ))}</ul>
                )}
              </Card>
            </div>
            <div className="mt-4"><BriefBox title="Brief à donner à ton IA" prompt={ideaBrief(current.query, platform, r)} /></div>
            <div className="mt-4"><Note>Mots comparés au nom des jeux : {(r.groups ?? []).map((g) => g[0]).join(", ")} (avec synonymes) — un jeu doit en contenir au moins {r.min_match}. <Link href="/explorer/methodology" className="underline">Règles des verdicts</Link>.</Note></div>
          </>)}
        </div>
        <Card className="h-fit">
          <CardHeader title="Historique" />
          {(history ?? []).length === 0 ? <Empty title="Aucune analyse" /> : (
            <ul>{(history ?? []).map((h) => (
              <li key={h.id}><Link href={`/idea-checker?id=${h.id}`} className="flex items-center justify-between gap-2 border-b border-line/60 px-4 py-2.5 last:border-0 hover:bg-card-2">
                <div className="min-w-0"><div className="truncate text-sm">{h.query}</div><div className="text-xs text-faint">{h.platforms?.[0] === "steam" ? "Steam" : "Roblox"} · {ago(h.created_at)}</div></div>
                <VerdictBadge verdict={h.verdict} /></Link></li>
            ))}</ul>
          )}
        </Card>
      </div>
    </>
  );
}
