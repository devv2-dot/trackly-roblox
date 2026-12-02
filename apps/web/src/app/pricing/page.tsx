import { Check } from "lucide-react";
import { PublicNav, PublicFooter } from "@/components/public/PublicNav";
import { ButtonLink, Card, cn } from "@/components/ui";
import { PLANS, PLAN_FEATURES } from "@/lib/plans";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata = { title: "Tarifs" };

export default async function Pricing() {
  let signedIn = false;
  if (isSupabaseConfigured) {
    const supabase = await createClient();
    signedIn = !!(await supabase.auth.getUser()).data.user;
  }
  return (
    <>
      <PublicNav signedIn={signedIn} />
      <main className="mx-auto max-w-6xl px-4 py-20">
        <div className="text-center">
          <h1 className="text-4xl font-semibold tracking-tight">Des tarifs simples.</h1>
          <p className="mt-3 text-muted">Sans engagement, résiliable à tout moment. Prix TTC.</p>
        </div>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {PLANS.map((p) => (
            <Card key={p.id} className={cn("flex flex-col p-6", p.highlight && "border-accent/50 ring-1 ring-accent/30")}>
              <div className="flex items-center justify-between">
                <div className="font-medium">{p.name}</div>
                {p.highlight && <span className="rounded-md bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent-2">Le plus choisi</span>}
              </div>
              <p className="mt-1 text-sm text-muted">{p.tagline}</p>
              <div className="mt-6 flex items-baseline gap-1"><span className="text-4xl font-semibold">{p.price}</span><span className="text-sm text-muted">{p.period}</span></div>
              <ButtonLink href={signedIn ? `/settings/billing?plan=${p.id}` : `/signup`} variant={p.highlight ? "accent" : "ghost"} className="mt-6">
                Choisir {p.name}
              </ButtonLink>
            </Card>
          ))}
        </div>
        <Card className="mt-10 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-5 py-3 font-medium">Fonctionnalité</th>
              {PLANS.map((p) => <th key={p.id} className="px-5 py-3 text-center font-medium">{p.name}</th>)}
            </tr></thead>
            <tbody>
              {PLAN_FEATURES.map((f) => (
                <tr key={f.label} className="border-b border-line/60 last:border-0">
                  <td className="px-5 py-3 text-muted">{f.label}</td>
                  {f.values.map((v, i) => <td key={i} className="px-5 py-3 text-center">{v === "✓" ? <Check className="mx-auto size-4 text-up" /> : v === "—" ? <span className="text-faint">—</span> : v}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <p className="mt-4 text-center text-xs text-faint">Paiement sécurisé par Stripe. Les droits de chaque offre sont vérifiés côté serveur et dans la base de données.</p>
      </main>
      <PublicFooter />
    </>
  );
}
