import { Check } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Badge, Button, Card, CardHeader, Note, cn } from "@/components/ui";
import { PLANS } from "@/lib/plans";
import { isStripeConfigured } from "@/lib/env";
import { date } from "@/lib/format";

export const metadata = { title: "Abonnement" };

export default async function Billing({ searchParams }: { searchParams: Promise<{ plan?: string; status?: string }> }) {
  const sp = await searchParams;
  const { supabase: db, plan } = await requireSession();
  const { data: subs } = await db.from("subscriptions").select("plan, status, current_period_end, provider_customer_id, studio_id").order("created_at", { ascending: false });
  const active = subs?.find((s) => ["active", "trialing", "past_due"].includes(s.status));

  return (
    <div className="space-y-6">
      {sp.status === "success" && <Note>Paiement reçu. L&apos;activation prend quelques secondes (confirmation par Stripe) ; recharge la page si besoin.</Note>}
      <Card>
        <CardHeader title="Abonnement actuel" />
        <div className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <div className="text-lg font-semibold">{plan ? `Trackly ${plan[0].toUpperCase()}${plan.slice(1)}` : "Aucun abonnement"}</div>
            {active && <div className="text-sm text-muted">Statut : {active.status}{active.current_period_end && ` · renouvellement le ${date(active.current_period_end)}`}{active.studio_id && " · via ton Studio"}</div>}
          </div>
          {active?.provider_customer_id && isStripeConfigured && (
            <form action="/api/stripe/portal" method="post"><Button>Gérer / résilier / factures</Button></form>
          )}
        </div>
      </Card>
      {!isStripeConfigured && (
        <Note>Le paiement n&apos;est pas encore configuré sur ce serveur (variables STRIPE_* absentes). Pour tester, active un abonnement manuellement avec <code>supabase/dev/activer_un_plan.sql</code> (voir LANCER.md).</Note>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((p) => (
          <Card key={p.id} className={cn("flex flex-col p-5", (sp.plan === p.id || p.highlight) && "border-accent/50")}>
            <div className="flex items-center justify-between"><span className="font-medium">{p.name}</span>{plan === p.id && <Badge tone="up"><Check className="size-3" />Actuel</Badge>}</div>
            <div className="mt-3"><span className="text-2xl font-semibold">{p.price}</span><span className="text-sm text-muted">{p.period}</span></div>
            <p className="mt-2 flex-1 text-sm text-muted">{p.tagline}</p>
            <form action="/api/stripe/checkout" method="post" className="mt-4">
              <input type="hidden" name="plan" value={p.id} />
              <Button variant={p.highlight ? "accent" : "ghost"} className="w-full" disabled={!isStripeConfigured || plan === p.id || (!!active && !!active.provider_customer_id)}>
                {plan === p.id ? "Offre actuelle" : active?.provider_customer_id ? "Changer via « Gérer »" : `Choisir ${p.name}`}
              </Button>
            </form>
          </Card>
        ))}
      </div>
      <p className="text-xs text-faint">Paiement sécurisé par Stripe. Trackly ne voit ni ne stocke tes coordonnées bancaires. Prix TTC, résiliable à tout moment.</p>
    </div>
  );
}
