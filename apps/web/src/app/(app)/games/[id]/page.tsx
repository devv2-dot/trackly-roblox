import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Star, StarOff, GitCompareArrows, Bell } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Badge, Button, ButtonLink, Card, CardHeader, Empty, GameThumb, Growth, Note, PlanGate, PlatformBadge, SignalBadge, Stat } from "@/components/ui";
import { Pills } from "@/components/Tabs";
import { PlayersChart } from "@/components/charts";
import { SaveToWorkspace } from "@/components/SaveToWorkspace";
import { toggleTrack } from "@/app/actions/workspace-refs";
import { createAlert } from "@/app/actions/alerts";
import { gameUrl, GAME_COLS, type Game, type Metrics, type Signal } from "@/lib/queries";
import { analyzeGame, gameBrief, type NicheCtx } from "@/lib/analysis";
import { BriefBox } from "@/components/BriefBox";
import { GradeBadge } from "@/components/GradeBadge";
import { Brain, ThumbsUp, TriangleAlert } from "lucide-react";
import { ago, date, hours, hoursAgoIso, num } from "@/lib/format";
import { hasPlan } from "@/lib/plans";

const PERIODS = { "24h": 24, "7d": 24 * 7, "13d": 24 * 13, "30d": 24 * 30 } as const;

export default async function GamePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ p?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase: db, plan, personalWorkspaceId, studioWorkspace } = await requireSession();
  if (!plan) return <PlanGate need="pro" feature="Game Tracker" />;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const period = (Object.keys(PERIODS).includes(sp.p ?? "") ? sp.p : "7d") as keyof typeof PERIODS;
  const since = hoursAgoIso(PERIODS[period]);

  const [{ data: game }, { data: m }, { data: snaps }, { data: sig }, { data: tracked }, { data: niches }, { data: ups }] = await Promise.all([
    db.from("games").select(GAME_COLS).eq("id", id).maybeSingle(),
    db.from("game_metrics").select("*").eq("game_id", id).maybeSingle(),
    db.from("game_snapshots").select("captured_at, players").eq("game_id", id).gte("captured_at", since).order("captured_at").limit(2000),
    db.from("latest_signals").select("*").eq("game_id", id).maybeSingle(),
    db.from("tracked_games").select("workspace_id").eq("game_id", id),
    db.from("game_niches").select("niche_id, confidence, niches(name, slug)").eq("game_id", id),
    db.from("game_updates").select("updated_at_source").eq("game_id", id).order("updated_at_source", { ascending: false }).limit(5),
  ]);
  if (!game) notFound();
  const g = game as Game;
  const mm = m as Metrics | null;
  const nicheIds = (niches ?? []).map((n) => n.niche_id);
  const { data: nsnaps } = await db.from("latest_niche_snapshots").select("niche_id, status, game_count, total_players, rule_trace")
    .eq("platform", g.platform).in("niche_id", nicheIds.length ? nicheIds : ["00000000-0000-0000-0000-000000000000"]);
  const nicheCtx: NicheCtx[] = (niches ?? []).map((n) => {
    const ni = n.niches as unknown as { name: string; slug: string };
    const snap = nsnaps?.find((x) => x.niche_id === n.niche_id);
    const t = (snap?.rule_trace ?? {}) as { verdict?: { reason?: string }; leaders?: NicheCtx["leaders"] };
    return { name: ni.name, slug: ni.slug, verdict: snap?.status ?? null, reason: t.verdict?.reason ?? null,
      gameCount: snap?.game_count ?? 0, totalPlayers: snap?.total_players ?? null, leaders: t.leaders ?? [] };
  }).sort((a, b) => (b.totalPlayers ?? 0) - (a.totalPlayers ?? 0));
  const analysis = analyzeGame(g, mm, (sig as Signal | null) ?? null, nicheCtx);
  const isTrackedPersonal = tracked?.some((t) => t.workspace_id === personalWorkspaceId);
  const isTrackedStudio = tracked?.some((t) => t.workspace_id === studioWorkspace?.id);
  const covered = Number(mm?.history_hours ?? 0);
  const likeRatio = mm?.likes != null && mm?.dislikes != null && mm.likes + mm.dislikes > 0 ? mm.likes / (mm.likes + mm.dislikes) : null;
  const reviewRatio = mm?.reviews_total ? (mm.reviews_positive ?? 0) / mm.reviews_total : null;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <GameThumb src={g.thumbnail_url} name={g.name} size={64} />
          <div>
            <div className="flex flex-wrap items-center gap-2"><PlatformBadge platform={g.platform} /><SignalBadge status={sig?.status} />
              {(niches ?? []).map((n) => { const ni = n.niches as unknown as { name: string; slug: string }; return <Link key={ni.slug} href={`/explorer/niche/${ni.slug}?platform=${g.platform}`}><Badge>{ni.name}</Badge></Link>; })}
            </div>
            <h1 className="mt-1.5 text-xl font-semibold tracking-tight">{g.name}</h1>
            <div className="mt-0.5 text-sm text-muted">
              {g.creator_name ? <Link href={`/games?platform=${g.platform}&creator=${encodeURIComponent(g.creator_name)}`} className="hover:underline">{g.creator_name}</Link> : "Créateur inconnu"}
              {g.genre && <> · {g.genre}</>}
              {" · "}<a href={gameUrl(g)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">Voir sur {g.platform === "roblox" ? "Roblox" : "Steam"}<ExternalLink className="size-3" /></a>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <form action={toggleTrack}><input type="hidden" name="game_id" value={g.id} /><input type="hidden" name="target" value="personal" />
            <Button variant={isTrackedPersonal ? "ghost" : "accent"}>{isTrackedPersonal ? <><StarOff className="size-4" />Ne plus suivre</> : <><Star className="size-4" />Suivre</>}</Button></form>
          {studioWorkspace && <form action={toggleTrack}><input type="hidden" name="game_id" value={g.id} /><input type="hidden" name="target" value="studio" />
            <Button>{isTrackedStudio ? "Retirer du Studio" : "Suivre en Studio"}</Button></form>}
          <ButtonLink href={`/games/compare?ids=${g.id}`}><GitCompareArrows className="size-4" />Comparer</ButtonLink>
          <SaveToWorkspace refType="game" refId={g.id} title={g.name} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Joueurs actuels" value={num(mm?.players_now)} hint={mm?.last_snapshot ? `relevé ${ago(mm.last_snapshot)}` : undefined} />
        <Stat label="Pic observé" value={num(mm?.peak_players)} hint={mm?.peak_at ? date(mm.peak_at) : "par Trackly"} />
        <Stat label="24 h" value={<Growth value={mm?.growth_24h} />} />
        <Stat label="7 jours" value={<Growth value={mm?.growth_7d} />} />
        {g.platform === "roblox" ? (<>
          <Stat label="Visites" value={num(mm?.visits)} />
          <Stat label="Favoris · likes" value={num(mm?.favorites)} hint={likeRatio != null ? `${Math.round(likeRatio * 100)} % de likes (${num(mm?.likes)})` : "likes indisponibles"} />
        </>) : (<>
          <Stat label="Avis" value={num(mm?.reviews_total)} />
          <Stat label="Avis positifs" value={reviewRatio != null ? `${Math.round(reviewRatio * 100)} %` : "—"} />
        </>)}
      </div>

      <Card className="mt-6">
        <CardHeader title="Analyse Trackly" icon={<Brain className="size-4 text-accent-2" />} sub="Générée automatiquement à partir des relevés, de la niche et des concurrents"
          action={<GradeBadge hours={mm?.history_hours} withLabel />} />
        <div className="space-y-4 p-4">
          <div className="flex items-center gap-2"><Badge tone={analysis.tone}>Verdict</Badge><span className="text-sm font-medium">{analysis.headline}</span></div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-up"><ThumbsUp className="size-3.5" />Points forts</div>
              {analysis.strengths.length ? <ul className="space-y-1 text-sm">{analysis.strengths.map((x, i) => <li key={i}>• {x}</li>)}</ul> : <p className="text-sm text-faint">Aucun point fort net pour l&apos;instant.</p>}
            </div>
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-warn"><TriangleAlert className="size-3.5" />Points de vigilance</div>
              {analysis.risks.length ? <ul className="space-y-1 text-sm">{analysis.risks.map((x, i) => <li key={i}>• {x}</li>)}</ul> : <p className="text-sm text-faint">Aucun signal d&apos;alerte.</p>}
            </div>
          </div>
          {analysis.facts.length > 0 && <ul className="space-y-0.5 border-t border-line pt-3 text-xs text-muted">{analysis.facts.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        </div>
      </Card>

      <div className="mt-6"><BriefBox title="Brief IA pour ce jeu" prompt={gameBrief(g, mm, analysis, nicheCtx)} /></div>

      <Card className="mt-6">
        <CardHeader title="Évolution des joueurs" sub={`Historique disponible : ${hours(covered)} (${mm?.snapshot_count ?? 0} relevés depuis le ${date(mm?.first_snapshot)})`}
          action={<Pills param="p" active={period} base={{}} options={[{ v: "24h", l: "24 h" }, { v: "7d", l: "7 j" }, { v: "13d", l: "13 j" }, { v: "30d", l: "30 j" }]} />} />
        <div className="p-4">
          {covered < PERIODS[period] && <div className="mb-3"><Note>Trackly suit ce jeu depuis {hours(covered)} : la courbe ne couvre pas encore toute la période demandée.</Note></div>}
          <PlayersChart points={(snaps ?? []).map((s) => ({ t: s.captured_at, players: s.players }))} />
        </div>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Informations" />
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-3">
            <Info k="Plateforme" v={g.platform === "roblox" ? "Roblox" : "Steam"} />
            <Info k={g.platform === "roblox" ? "Universe ID" : "App ID"} v={g.external_id} />
            <Info k="Développeur / studio" v={g.creator_name ?? "—"} />
            <Info k={g.platform === "roblox" ? "Création" : "Sortie"} v={date(g.source_created_at ?? g.release_date)} />
            <Info k="Dernière mise à jour connue" v={g.source_updated_at ? date(g.source_updated_at) : "—"} />
            <Info k="1re observation Trackly" v={date(g.first_seen_at)} />
            <Info k="Joueurs à la 1re observation" v={num(mm?.first_players)} />
            <Info k="Évolution depuis" v={<Growth value={mm?.growth_since_first} />} />
            <Info k="3 jours" v={<Growth value={mm?.growth_3d} />} />
          </dl>
          {g.description && <p className="line-clamp-4 border-t border-line px-4 py-3 text-sm text-muted">{g.description}</p>}
          {(ups ?? []).length > 0 && <div className="border-t border-line px-4 py-3 text-xs text-muted">Mises à jour détectées : {(ups ?? []).map((u) => date(u.updated_at_source)).join(" · ")}</div>}
        </Card>

        <Card>
          <CardHeader title="Alerte sur ce jeu" icon={<Bell className="size-4 text-muted" />} />
          {!hasPlan(plan, "max") ? <Empty title="Alertes personnalisées : offre Max" action={<ButtonLink href="/settings/billing">Voir les offres</ButtonLink>} /> : (
            <form action={createAlert} className="space-y-3 p-4">
              <input type="hidden" name="game_id" value={g.id} />
              <div><label className="label">Condition</label>
                <select name="kind" className="input"><option value="players_above">Dépasse N joueurs</option><option value="players_below">Passe sous N joueurs</option><option value="growth_above">Croissance 24 h ≥ N %</option><option value="drop_above">Baisse 24 h ≥ N %</option></select></div>
              <div><label className="label">Seuil (N)</label><input name="threshold" type="number" min={0} required className="input" placeholder="5000" /></div>
              <div><label className="label">Canal</label>
                <select name="channel" className="input"><option value="in_app">Dans Trackly</option><option value="email">E-mail</option><option value="both">Les deux</option></select></div>
              <Button variant="accent" className="w-full">Créer l&apos;alerte</Button>
            </form>
          )}
        </Card>
      </div>
      {sig && (
        <div className="mt-4"><Note>Statut {sig.status} calculé sur {sig.data_points} relevés ({hours(sig.history_hours)} d&apos;historique).{(sig.explanation as { confirmed_rise?: boolean }).confirmed_rise ? " Hausse confirmée sur les 3 derniers relevés horaires." : ""}</Note></div>
      )}
    </>
  );
}

function Info({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><dt className="text-xs text-faint">{k}</dt><dd className="mt-0.5">{v}</dd></div>;
}
