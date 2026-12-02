import { Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Méthodologie" };

const rows = [
  ["Roblox — Breakout", "Hausse des joueurs confirmée sur les 3 derniers relevés horaires, entre 1 000 et 200 000 joueurs, et au moins +50 % sur 24 h par rapport au marché (ou rythme équivalent sur 3 h)."],
  ["Roblox — Rising", "Hausse confirmée sur les 3 derniers relevés horaires, entre 1 000 et 200 000 joueurs."],
  ["Roblox — Watching", "Entre 100 et 200 000 joueurs et +5 % en 3 h, ou +10 points au-dessus du marché sur 24 h, ou jeu de moins de 60 jours en hausse."],
  ["Steam — Breakout", "Avis multipliés par 2 en 7 jours (au moins 10 avis au départ), ou hausse des joueurs confirmée sur 3 relevés horaires avec +50 % au-dessus du marché."],
  ["Steam — Rising", "Hausse confirmée sur 3 relevés horaires avec au moins 200 joueurs, ou +25 points au-dessus du marché sur 24 h."],
  ["Steam — Watching", "Jeu sorti il y a moins de 90 jours et en hausse, ou +10 points au-dessus du marché sur 24 h."],
];
const verdicts = [
  ["Open", "Moins de 3 concurrents actifs (≥ 50 joueurs)."],
  ["Dominated", "Le n°1 capte au moins 60 % des joueurs de la niche."],
  ["Heating", "Joueurs de la niche +20 % sur 7 j ET au moins 3 nouveaux jeux en 30 j."],
  ["Forming", "3 à 10 concurrents dont au moins un jeu de moins de 60 j dans le top 5."],
  ["Crowded", "Plus de 30 concurrents et marché fragmenté (HHI < 0,15), ou plus de 10 concurrents sans autre signal."],
  ["Established", "Marché stable (±10 % sur 7 j) dont le leader a plus d'un an."],
];

export default function Methodology() {
  return (
    <>
      <PageHeader title="Méthodologie" description="Les règles sont appliquées dans cet ordre, à partir des seuls relevés collectés par Trackly." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 font-medium">Statuts des jeux</h2>
          <p className="mb-4 text-sm text-muted">Roblox et Steam ont chacun leurs règles. Conditions minimales : 4 relevés et 50 joueurs. La croissance est comparée à la <em>médiane de la même plateforme</em> pour neutraliser les effets heure/week-end. La note A à D indique la fiabilité (A = 7 jours d&apos;historique ou plus, D = moins de 24 h).</p>
          <dl className="space-y-3 text-sm">{rows.map(([k, v]) => <div key={k}><dt className="font-medium">{k}</dt><dd className="text-muted">{v}</dd></div>)}</dl>
          <p className="mt-4 text-sm text-muted">Score (0–100) : croissance relative 24 h et 3 j, bonus pour les jeux récents (&lt; 30 j : +20, &lt; 60 j : +12), malus pour les très gros jeux (≥ 100 000 joueurs : −15). Un jeu avec beaucoup de joueurs n&apos;est donc pas automatiquement une opportunité.</p>
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 font-medium">Verdicts de marché (niches & Idea Checker)</h2>
          <dl className="space-y-3 text-sm">{verdicts.map(([k, v]) => <div key={k}><dt className="font-medium">{k}</dt><dd className="text-muted">{v}</dd></div>)}</dl>
        </Card>
        <Card className="p-5 lg:col-span-2">
          <h2 className="mb-3 font-medium">Sources et limites</h2>
          <ul className="space-y-2 text-sm text-muted">
            <li>• Roblox : interfaces web publiques (games.roblox.com, thumbnails). Elles ne sont pas contractuelles et peuvent changer ; les valeurs manquantes restent vides, jamais remplacées par 0.</li>
            <li>• Niches : sur Roblox, un jeu est classé uniquement d&apos;après son nom ; sur Steam, d&apos;après son nom et ses genres officiels. Idea Checker : comparaison avec le nom des jeux (mots + synonymes).</li>
            <li>• Track record : chaque jeu classé Rising ou Breakout est enregistré avec ses joueurs au moment du repérage, pour mesurer ensuite si le signal était juste.</li>
            <li>• Steam : Steam Web API officielle (joueurs actuels), IUserReviewsService (avis), store API (fiche).</li>
            <li>• « Pic observé » = maximum relevé par Trackly, pas le record historique du jeu.</li>
            <li>• Les variations 24 h / 3 j / 7 j utilisent le relevé le plus proche de l&apos;horizon ; sans relevé, la valeur reste « — ».</li>
            <li>• Aucune estimation de ventes ni de revenus n&apos;est présentée.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
