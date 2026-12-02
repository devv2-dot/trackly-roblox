import Link from "next/link";
import { X } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Card, CardHeader, Empty, GameThumb, Growth, PageHeader, PlanGate, PlatformBadge, Table, Td, Th, Note } from "@/components/ui";
import { CompareChart } from "@/components/charts";
import { gamesWithMetrics, GAME_COLS, type Game } from "@/lib/queries";
import { LIMITS } from "@/lib/plans";
import { date, hours, hoursAgoIso, num } from "@/lib/format";

export const metadata = { title: "Comparer des jeux" };

export default async function Compare({ searchParams }: { searchParams: Promise<{ ids?: string; q?: string }> }) {
  const sp = await searchParams;
  const { supabase: db, plan } = await requireSession();
  if (!plan) return <PlanGate need="pro" feature="La comparaison" />;
  const max = LIMITS[plan].compare;
  const ids = (sp.ids ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, max);
  const gm = await gamesWithMetrics(db, ids);
  const since = hoursAgoIso(14 * 24);
  const series = await Promise.all(ids.map(async (id) => {
    const { data } = await db.from("game_snapshots").select("captured_at, players").eq("game_id", id).gte("captured_at", since).order("captured_at").limit(2000);
    return { name: gm.get(id)?.game.name ?? "?", points: (data ?? []).map((d) => ({ t: d.captured_at, players: d.players })) };
  }));
  const q = (sp.q ?? "").trim().slice(0, 80);
  const results = q ? ((await db.from("games").select(GAME_COLS).ilike("name", `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`).limit(8)).data ?? []) as Game[] : [];
  const link = (list: string[]) => `/games/compare?ids=${list.join(",")}`;

  return (
    <>
      <PageHeader title="Comparer des jeux" description={`Jusqu'à ${max} jeux avec ton offre. Courbes sur les 14 derniers jours disponibles.`} />
      <Card className="mb-6 p-4">
        <div className="flex flex-wrap gap-2">
          {ids.map((id) => { const g = gm.get(id)?.game; return (
            <Link key={id} href={link(ids.filter((x) => x !== id))} className="flex items-center gap-2 rounded-lg border border-line bg-card-2 px-2.5 py-1.5 text-sm hover:border-down/50">
              {g?.name ?? id}<X className="size-3.5 text-faint" /></Link>); })}
          {ids.length < max && (
            <form className="flex gap-2"><input type="hidden" name="ids" value={ids.join(",")} /><input name="q" defaultValue={q} placeholder="Ajouter un jeu…" className="input w-56" /><button className="rounded-lg border border-line px-3 text-sm">Chercher</button></form>
          )}
        </div>
        {results.length > 0 && ids.length < max && (
          <div className="mt-3 flex flex-wrap gap-2">{results.filter((r) => !ids.includes(r.id)).map((r) => (
            <Link key={r.id} href={link([...ids, r.id])} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">+ {r.name} <span className="text-faint">({r.platform})</span></Link>
          ))}</div>
        )}
      </Card>
      {ids.length === 0 ? <Card><Empty title="Ajoute au moins un jeu à comparer" /></Card> : (<>
        <Card className="mb-6"><CardHeader title="Joueurs" /><div className="p-4"><CompareChart series={series} /></div></Card>
        <Card>
          <Table>
            <thead><tr><Th>Jeu</Th><Th right>Joueurs</Th><Th right>Pic observé</Th><Th right>24 h</Th><Th right>3 j</Th><Th right>7 j</Th><Th right>Visites / avis</Th><Th>Création / sortie</Th><Th right>Historique</Th></tr></thead>
            <tbody>{ids.map((id) => { const e = gm.get(id); if (!e) return null; const { game: g, m } = e; return (
              <tr key={id}>
                <Td><Link href={`/games/${id}`} className="flex items-center gap-2"><GameThumb src={g.thumbnail_url} name={g.name} size={26} /><span className="font-medium">{g.name}</span><PlatformBadge platform={g.platform} /></Link></Td>
                <Td right>{num(m?.players_now)}</Td><Td right>{num(m?.peak_players)}</Td>
                <Td right><Growth value={m?.growth_24h} /></Td><Td right><Growth value={m?.growth_3d} /></Td><Td right><Growth value={m?.growth_7d} /></Td>
                <Td right>{g.platform === "roblox" ? num(m?.visits) : num(m?.reviews_total)}</Td>
                <Td className="text-muted">{date(g.source_created_at ?? g.release_date)}</Td>
                <Td right className="text-muted">{hours(m?.history_hours)}</Td>
              </tr>); })}</tbody>
          </Table>
        </Card>
        <div className="mt-4"><Note>La meilleure croissance se lit sur la même fenêtre pour tous les jeux : si un jeu a moins d&apos;historique, sa valeur 3 j ou 7 j reste vide plutôt que d&apos;être estimée.</Note></div>
      </>)}
    </>
  );
}
