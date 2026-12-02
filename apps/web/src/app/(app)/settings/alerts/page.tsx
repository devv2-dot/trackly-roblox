import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { Button, ButtonLink, Card, CardHeader, Empty, Note, Table, Td, Th } from "@/components/ui";
import { createAlert, deleteAlert, toggleAlert } from "@/app/actions/alerts";
import { hasPlan } from "@/lib/plans";
import { ago } from "@/lib/format";
import { isEmailConfigured } from "@/lib/env";

export const metadata = { title: "Alertes" };

const KIND: Record<string, string> = {
  players_above: "dépasse {n} joueurs", players_below: "passe sous {n} joueurs", growth_above: "croissance 24 h ≥ {n} %",
  drop_above: "baisse 24 h ≥ {n} %", niche_accelerating: "niche +{n} % sur 7 j", new_competitor: "nouveau concurrent dans la niche",
};

export default async function Alerts() {
  const { supabase: db, plan } = await requireSession();
  if (!hasPlan(plan, "max")) return <Card><Empty title="Alertes personnalisées : offre Max" action={<ButtonLink href="/settings/billing" variant="accent">Voir les offres</ButtonLink>}>Sois prévenu quand un jeu dépasse un seuil, accélère, chute, ou quand une niche s&apos;emballe.</Empty></Card>;
  const [{ data: rules }, { data: niches }] = await Promise.all([
    db.from("alert_rules").select("id, kind, threshold, channel, enabled, last_fired_at, game_id, niche_id, games(name), niches(name)").order("created_at", { ascending: false }),
    db.from("niches").select("id, name").order("name"),
  ]);
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Mes règles" sub="Évaluées après chaque collecte. Une même règle ne se déclenche pas plus d'une fois toutes les 12 h." />
        {(rules ?? []).length === 0 ? <Empty title="Aucune règle">Crée une alerte jeu depuis sa fiche (Game Tracker) ou une alerte niche ci-dessous.</Empty> : (
          <Table>
            <thead><tr><Th>Cible</Th><Th>Condition</Th><Th>Canal</Th><Th>Dernier déclenchement</Th><Th /></tr></thead>
            <tbody>{(rules ?? []).map((r) => (
              <tr key={r.id} className={r.enabled ? "" : "opacity-50"}>
                <Td>{r.game_id ? <Link href={`/games/${r.game_id}`} className="hover:underline">{(r.games as unknown as { name: string })?.name}</Link> : (r.niches as unknown as { name: string })?.name}</Td>
                <Td className="text-muted">{KIND[r.kind].replace("{n}", String(r.threshold))}</Td>
                <Td className="text-muted">{{ in_app: "Trackly", email: "E-mail", both: "Trackly + e-mail" }[r.channel as string]}</Td>
                <Td className="text-muted">{ago(r.last_fired_at)}</Td>
                <Td><div className="flex justify-end gap-1">
                  <form action={toggleAlert}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="enabled" value={String(!r.enabled)} /><button className="rounded-md border border-line px-2 py-1 text-xs">{r.enabled ? "Pause" : "Activer"}</button></form>
                  <form action={deleteAlert}><input type="hidden" name="id" value={r.id} /><button className="rounded-md border border-line px-2 py-1 text-xs text-down">Supprimer</button></form>
                </div></Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Nouvelle alerte de niche" />
        <form action={createAlert} className="grid gap-3 p-4 sm:grid-cols-4 sm:items-end">
          <div><label className="label">Niche</label><select name="niche_id" required className="input">{(niches ?? []).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></div>
          <div><label className="label">Condition</label><select name="kind" className="input"><option value="niche_accelerating">Accélère de N % sur 7 j</option><option value="new_competitor">Nouveau concurrent</option></select></div>
          <div><label className="label">N</label><input name="threshold" type="number" min={0} defaultValue={20} className="input" /></div>
          <div><label className="label">Canal</label><select name="channel" className="input"><option value="in_app">Trackly</option><option value="email">E-mail</option><option value="both">Les deux</option></select></div>
          <Button variant="accent" className="sm:col-span-4 sm:justify-self-end">Créer</Button>
        </form>
      </Card>
      {!isEmailConfigured && <Note>Les e-mails d&apos;alerte sont envoyés par le collecteur via Resend (RESEND_API_KEY). Sans cette clé, seules les notifications dans Trackly fonctionnent.</Note>}
    </div>
  );
}
