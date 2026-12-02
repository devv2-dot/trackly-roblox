import Link from "next/link";
import { Compass, Lightbulb, Gamepad2, GitCompareArrows, Bell, Plug, ArrowRight } from "lucide-react";
import { PublicNav, PublicFooter } from "@/components/public/PublicNav";
import { ButtonLink, Card, GameThumb, Growth, SignalBadge } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { ago, num } from "@/lib/format";
import { SetupNotice } from "@/components/public/SetupNotice";

export const dynamic = "force-dynamic";

async function publicStats() {
  // Lecture serveur : uniquement des agrégats, jamais de données utilisateur.
  try {
    const { data } = await (await createClient()).rpc("landing_stats");
    const d = data as { roblox: number; steam: number; moving: number; last_collect: string | null;
      top: { status: string; score: number; growth_24h: number | null; name: string; platform: string; thumbnail_url: string | null }[] };
    return { roblox: d.roblox, steam: d.steam, rising: d.moving, lastRun: d.last_collect, top: d.top ?? [] };
  } catch {
    return null;
  }
}

export default async function Home() {
  if (!isSupabaseConfigured) return <SetupNotice />;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const stats = await publicStats();

  return (
    <>
      <PublicNav signedIn={!!user} />
      <main>
        <section className="mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-20 lg:grid-cols-[1.1fr_1fr] lg:items-center">
          <div>
            <p className="mb-4 text-xs font-medium uppercase tracking-[0.2em] text-accent-2">Radar for Game Makers</p>
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">
              Repère les jeux Roblox et Steam<br /><span className="text-muted">avant qu&apos;ils explosent.</span>
            </h1>
            <p className="mt-5 max-w-lg text-base text-muted">
              Joueurs relevés heure par heure, niches qui se forment, verdict sur ton idée de jeu. Chaque chiffre affiche sa source et l&apos;historique réellement collecté.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href={user ? "/dashboard" : "/signup"} variant="primary">{user ? "Ouvrir Trackly" : "Créer un compte"} <ArrowRight className="size-4" /></ButtonLink>
              <ButtonLink href="/pricing">Voir les tarifs</ButtonLink>
            </div>
          </div>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3 text-sm">
              <span className="font-medium">Signaux les plus forts</span>
              <span className="text-xs text-faint">{stats?.lastRun ? `Collecte ${ago(stats.lastRun)}` : "En attente de la première collecte"}</span>
            </div>
            {stats && stats.top.length > 0 ? stats.top.map((s, i) => {
              const g = s;
              return (
                <div key={i} className="flex items-center gap-3 border-b border-line/60 px-4 py-3 last:border-0">
                  <GameThumb src={g?.thumbnail_url} name={g?.name ?? "?"} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{g?.name}</div>
                    <div className="text-xs text-faint">{g?.platform === "roblox" ? "Roblox" : "Steam"} · joueurs sur 24 h</div>
                  </div>
                  <SignalBadge status={s.status} />
                  <span className="w-16 text-right text-sm"><Growth value={s.growth_24h} /></span>
                </div>
              );
            }) : (
              <div className="px-4 py-10 text-center text-sm text-muted">
                Aucun signal pour l&apos;instant : il faut au moins 12 h de mesures avant de détecter une tendance.
              </div>
            )}
          </Card>
        </section>

        <section className="mx-auto max-w-6xl px-4">
          <div className="grid overflow-hidden rounded-xl border border-line sm:grid-cols-3">
            {[
              { v: stats?.roblox, l: "jeux Roblox suivis" },
              { v: stats?.steam, l: "jeux Steam suivis" },
              { v: stats?.rising, l: "jeux en mouvement (6 dernières heures)" },
            ].map((x, i) => (
              <div key={i} className="border-line p-5 sm:border-r sm:last:border-r-0 max-sm:border-b">
                <div className="tnum text-3xl font-semibold">{num(x.v ?? 0)}</div>
                <div className="mt-1 text-xs text-muted">{x.l}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-faint">« Suivi » = jeu présent dans la base Trackly et relevé à chaque collecte. Chiffres calculés en direct depuis la base.</p>
        </section>

        <section id="features" className="mx-auto max-w-6xl px-4 py-24">
          <h2 className="text-2xl font-semibold tracking-tight">Tout ce qu&apos;il faut pour choisir ton prochain jeu.</h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { i: Compass, t: "Explorer", d: "Niches classées Open, Forming, Heating, Crowded, Dominated ou Established, avec les règles qui expliquent chaque verdict." },
              { i: Lightbulb, t: "Idea Checker", d: "Tape ton idée : concurrents, leader, répartition des joueurs et nouveaux entrants." },
              { i: Gamepad2, t: "Game Tracker", d: "Fiche de chaque jeu, courbes 24 h à 30 j, comparaisons, suivi des mises à jour." },
              { i: GitCompareArrows, t: "Cross-Platform", d: "Les concepts qui marchent sur Steam et n'ont pas encore d'équivalent clair sur Roblox." },
              { i: Bell, t: "Alertes", d: "Préviens-moi quand un jeu dépasse 5 000 joueurs ou qu'une niche accélère. In-app et e-mail." },
              { i: Plug, t: "Connexion Claude", d: "Branche ton propre Claude sur les données Trackly via MCP et pose tes questions en langage naturel." },
            ].map(({ i: I, t, d }) => (
              <Card key={t} className="p-5">
                <I className="size-5 text-accent-2" strokeWidth={1.75} />
                <div className="mt-4 font-medium">{t}</div>
                <p className="mt-1.5 text-sm text-muted">{d}</p>
              </Card>
            ))}
          </div>
        </section>

        <section id="data" className="mx-auto max-w-6xl px-4 pb-24">
          <Card className="p-6 sm:p-8">
            <h2 className="text-lg font-semibold">Des données réelles, et leurs limites affichées.</h2>
            <ul className="mt-4 grid gap-3 text-sm text-muted sm:grid-cols-2">
              <li>• Roblox : joueurs, visites, favoris, likes via les interfaces web publiques de Roblox.</li>
              <li>• Steam : joueurs via la Steam Web API officielle, avis via IUserReviewsService.</li>
              <li>• Historique = uniquement les relevés effectués par Trackly. Pas de faux 30 jours.</li>
              <li>• Roblox et Steam sont analysés séparément : chaque plateforme a ses propres règles.</li>
            </ul>
          </Card>
          <div className="mt-10 text-center">
            <Link href="/pricing" className="text-sm text-accent-2 hover:underline">Voir les offres →</Link>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}
