import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { Card, Empty, GameThumb, Growth, Note, PageHeader, PlanGate, SignalBadge, Table, Td, Th, VerdictBadge } from "@/components/ui";
import { Tabs, Pills } from "@/components/Tabs";
import { PlatformTabs } from "@/components/PlatformTabs";
import { Freshness } from "@/components/Freshness";
import { GradeBadge } from "@/components/GradeBadge";
import { gamesWithMetrics } from "@/lib/queries";
import { asPlatform, newGames, takingOff, type Platform } from "@/lib/radar";
import { date, num, short } from "@/lib/format";

export const metadata = { title: "Explorer" };

type SP = { tab?: string; platform?: string; status?: string; verdict?: string };
type DB = Awaited<ReturnType<typeof requireSession>>["supabase"];

export default async function Explorer({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { supabase: db, plan } = await requireSession();
  const tab = ["new", "niches", "record"].includes(sp.tab ?? "") ? sp.tab! : "games";
  const platform = asPlatform(sp.platform);
  const t = (key: string, label: string) => ({ key, label, href: `?tab=${key}&platform=${platform}` });

  return (
    <>
      <PageHeader title="Explorer" description="Jeux émergents, nouveautés, niches et track record. Roblox et Steam sont analysés séparément."
        actions={<><PlatformTabs active={platform} base={{ tab }} /><Freshness /></>} />
      <Tabs active={tab} tabs={[t("games", "Jeux émergents"), t("new", "Nouveautés"), t("niches", "Niches"), t("record", "Track record")]} />
      {!plan ? <PlanGate need="pro" feature="Explorer" />
        : tab === "games" ? <GamesTab db={db} platform={platform} status={sp.status} />
        : tab === "new" ? <NewTab db={db} platform={platform} />
        : tab === "niches" ? <NichesTab db={db} platform={platform} verdict={sp.verdict} />
        : <RecordTab db={db} platform={platform} />}
      <p className="mt-4 text-xs text-faint"><Link href="/explorer/methodology" className="underline hover:text-muted">Méthodologie : comment sont calculés les statuts et verdicts</Link></p>
    </>
  );
}

async function GamesTab({ db, platform, status }: { db: DB; platform: Platform; status?: string }) {
  const st = ["breakout", "rising", "watching"].includes(status ?? "") ? status! : "all";
  const rows = await takingOff(db, platform, 100, st === "all" ? undefined : st);
  return (
    <>
      <div className="mb-4"><Pills param="status" active={st} base={{ tab: "games", platform }} options={[{ v: "all", l: "Tous" }, { v: "breakout", l: "Breakout" }, { v: "rising", l: "Rising" }, { v: "watching", l: "Watching" }]} /></div>
      <Card>
        {rows.length === 0 ? (
          <Empty title="Aucun jeu émergent pour l'instant">Il faut au moins 4 relevés horaires consécutifs pour confirmer une hausse. Un jeu très joué mais stable n&apos;apparaît pas ici : ce n&apos;est pas une opportunité.</Empty>
        ) : (
          <Table>
            <thead><tr><Th>Jeu</Th><Th>Statut</Th><Th right>Joueurs</Th><Th right>3 dernières h</Th><Th right>24 h</Th><Th right>7 j</Th>
              {platform === "steam" ? <Th right>Avis 7 j</Th> : <Th right>Visites</Th>}<Th>Créé / sorti</Th><Th>Fiabilité</Th></tr></thead>
            <tbody>{rows.map(({ s, game: g, m }) => {
              const e = s.explanation as { growth_3h?: number; reviews_growth_7d?: number };
              return (
                <tr key={s.game_id} className="hover:bg-card-2">
                  <Td><Link href={`/games/${g.id}`} className="flex items-center gap-2.5"><GameThumb src={g.thumbnail_url} name={g.name} size={30} /><span className="max-w-[260px] truncate font-medium">{g.name}</span></Link></Td>
                  <Td><SignalBadge status={s.status} /> <span className="ml-1 text-xs text-faint">{Math.round(s.score)}</span></Td>
                  <Td right>{num(m?.players_now)}</Td>
                  <Td right><Growth value={e.growth_3h} /></Td>
                  <Td right><Growth value={m?.growth_24h} /></Td>
                  <Td right><Growth value={m?.growth_7d} /></Td>
                  <Td right>{platform === "steam" ? (e.reviews_growth_7d != null ? `×${(1 + e.reviews_growth_7d).toFixed(1)}` : "—") : short(m?.visits)}</Td>
                  <Td className="whitespace-nowrap text-xs text-muted">{date(g.source_created_at ?? g.release_date)}</Td>
                  <Td><GradeBadge hours={m?.history_hours} /></Td>
                </tr>
              );
            })}</tbody>
          </Table>
        )}
      </Card>
      <div className="mt-4"><Note>« — » = Trackly n&apos;a pas encore assez d&apos;historique pour ce calcul (rien n&apos;est estimé). La note A à D indique la fiabilité : D = moins de 24 h de relevés.</Note></div>
    </>
  );
}

async function NewTab({ db, platform }: { db: DB; platform: Platform }) {
  const rows = await newGames(db, platform, 60);
  return (
    <Card>
      {rows.length === 0 ? <Empty title="Aucun nouveau jeu détecté">{platform === "roblox" ? "Jeux créés il y a moins de 14 jours." : "Jeux sortis il y a moins de 30 jours."}</Empty> : (
        <Table>
          <thead><tr><Th>Jeu</Th><Th>{platform === "roblox" ? "Créé le" : "Sorti le"}</Th><Th right>Joueurs</Th><Th right>Pic observé</Th><Th right>Depuis 1re obs.</Th><Th>Studio / créateur</Th><Th>Fiabilité</Th></tr></thead>
          <tbody>{rows.map(({ game: g, m }) => (
            <tr key={g.id} className="hover:bg-card-2">
              <Td><Link href={`/games/${g.id}`} className="flex items-center gap-2.5"><GameThumb src={g.thumbnail_url} name={g.name} size={30} /><span className="max-w-[260px] truncate font-medium">{g.name}</span></Link></Td>
              <Td className="text-muted">{date(g.source_created_at ?? g.release_date)}</Td>
              <Td right>{num(m?.players_now)}</Td><Td right>{num(m?.peak_players)}</Td><Td right><Growth value={m?.growth_since_first} /></Td>
              <Td className="text-muted">{g.creator_name ?? "—"}</Td><Td><GradeBadge hours={m?.history_hours} /></Td>
            </tr>
          ))}</tbody>
        </Table>
      )}
    </Card>
  );
}

async function NichesTab({ db, platform, verdict }: { db: DB; platform: Platform; verdict?: string }) {
  const v = ["open", "forming", "heating", "crowded", "dominated", "established"].includes(verdict ?? "") ? verdict! : "all";
  let q = db.from("latest_niche_snapshots").select("*, niches(name, slug)").eq("platform", platform);
  if (v !== "all") q = q.eq("status", v);
  const { data } = await q.order("total_players", { ascending: false, nullsFirst: false });
  return (
    <>
      <div className="mb-4"><Pills param="verdict" active={v} base={{ tab: "niches", platform }} options={[{ v: "all", l: "Tous" }, ...["open", "forming", "heating", "crowded", "dominated", "established"].map((x) => ({ v: x, l: x[0].toUpperCase() + x.slice(1) }))]} /></div>
      <Card>
        {(data ?? []).length === 0 ? <Empty title="Aucune niche pour ce filtre" /> : (
          <Table>
            <thead><tr><Th>Niche</Th><Th>Verdict</Th><Th right>Jeux</Th><Th right>Joueurs</Th><Th right>7 j</Th><Th right>Part du n°1</Th><Th right>Nouveaux (7 j)</Th></tr></thead>
            <tbody>{(data ?? []).map((n) => {
              const ni = n.niches as { name: string; slug: string };
              return (
                <tr key={n.id} className="hover:bg-card-2">
                  <Td><Link href={`/explorer/niche/${ni.slug}?platform=${platform}`} className="font-medium hover:underline">{ni.name}</Link></Td>
                  <Td><VerdictBadge verdict={n.status} /></Td><Td right>{num(n.game_count)}</Td><Td right>{num(n.total_players)}</Td>
                  <Td right><Growth value={n.growth_7d} /></Td><Td right>{n.leader_share != null ? `${Math.round(n.leader_share * 100)} %` : "—"}</Td><Td right>{num(n.new_games_7d)}</Td>
                </tr>
              );
            })}</tbody>
          </Table>
        )}
      </Card>
      <div className="mt-4"><Note>{platform === "roblox" ? "Sur Roblox, un jeu est classé dans une niche uniquement d'après son nom (les descriptions Roblox sont pleines de mots-clés trompeurs)." : "Sur Steam, un jeu est classé d'après son nom et ses genres officiels."}</Note></div>
    </>
  );
}

async function RecordTab({ db, platform }: { db: DB; platform: Platform }) {
  const { data } = await db.from("game_flags").select("*").eq("platform", platform).order("flagged_at", { ascending: false }).limit(200);
  const gm = await gamesWithMetrics(db, (data ?? []).map((f) => f.game_id));
  return (
    <>
      <Card>
        {(data ?? []).length === 0 ? <Empty title="Aucun jeu repéré pour l'instant">Chaque jeu classé Rising ou Breakout est enregistré ici avec ses joueurs au moment du repérage, pour mesurer ensuite si le signal était bon.</Empty> : (
          <Table>
            <thead><tr><Th>Jeu</Th><Th>Repéré le</Th><Th>Statut</Th><Th right>Joueurs au repérage</Th><Th right>Pic observé</Th><Th right>Multiplicateur</Th><Th right>Maintenant</Th></tr></thead>
            <tbody>{(data ?? []).map((f) => {
              const e = gm.get(f.game_id); if (!e) return null;
              const mult = f.players_at_flag && e.m?.peak_players ? Math.floor((e.m.peak_players / f.players_at_flag) * 10) / 10 : null;
              return (
                <tr key={f.game_id} className="hover:bg-card-2">
                  <Td><Link href={`/games/${f.game_id}`} className="flex items-center gap-2.5"><GameThumb src={e.game.thumbnail_url} name={e.game.name} size={28} /><span className="max-w-[240px] truncate">{e.game.name}</span></Link></Td>
                  <Td className="text-muted">{date(f.flagged_at)}</Td><Td><SignalBadge status={f.status_at_flag} /></Td>
                  <Td right>{num(f.players_at_flag)}</Td><Td right>{num(e.m?.peak_players)}</Td>
                  <Td right>{mult ? <span className={mult >= 2 ? "text-up" : ""}>×{mult}</span> : "—"}</Td><Td right>{num(e.m?.players_now)}</Td>
                </tr>
              );
            })}</tbody>
          </Table>
        )}
      </Card>
      <div className="mt-4"><Note>Multiplicateur = pic observé par Trackly ÷ joueurs au moment du repérage, arrondi vers le bas. C&apos;est un bilan, pas une prévision.</Note></div>
    </>
  );
}
