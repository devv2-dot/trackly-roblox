import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { planFromPrice, stripe } from "@/lib/stripe";

const STATUS: Record<string, "trialing" | "active" | "past_due" | "canceled" | "incomplete"> = {
  trialing: "trialing", active: "active", past_due: "past_due", unpaid: "past_due",
  canceled: "canceled", incomplete: "incomplete", incomplete_expired: "canceled", paused: "canceled",
};

/** Webhook Stripe : seule source de vérité pour les abonnements (signature vérifiée, idempotent). */
export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !secret) return NextResponse.json({ error: "missing signature" }, { status: 400 });
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(await req.text(), sig, secret);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const s = event.data.object as Stripe.Checkout.Session;
    if (s.subscription) await syncSubscription(await stripe().subscriptions.retrieve(String(s.subscription)));
  } else if (event.type.startsWith("customer.subscription.")) {
    await syncSubscription(event.data.object as Stripe.Subscription);
  }
  return NextResponse.json({ received: true });
}

async function syncSubscription(sub: Stripe.Subscription) {
  const admin = createAdminClient();
  const userId = sub.metadata?.user_id;
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) return;
  const mainItem = sub.items.data.find((i) => planFromPrice(i.price.id));
  const plan = planFromPrice(mainItem?.price.id);
  if (!plan) return;
  const seatItem = sub.items.data.find((i) => i.price.id === process.env.STRIPE_PRICE_STUDIO_SEAT);
  const periodEnd = (mainItem as unknown as { current_period_end?: number })?.current_period_end
    ?? (sub as unknown as { current_period_end?: number }).current_period_end;

  let studioId: string | null = null;
  if (plan === "studio") {
    const { data: existing } = await admin.from("studios").select("id").eq("owner_id", userId).maybeSingle();
    if (existing) studioId = existing.id;
    else if (STATUS[sub.status] === "active" || STATUS[sub.status] === "trialing") {
      const { data: profile } = await admin.from("profiles").select("display_name").eq("id", userId).maybeSingle();
      const { data: created } = await admin.from("studios").insert({ name: `Studio de ${profile?.display_name ?? "moi"}`.slice(0, 60), owner_id: userId }).select("id").single();
      studioId = created?.id ?? null;
    }
    if (studioId) await admin.from("studios").update({ seats_extra: seatItem?.quantity ?? 0 }).eq("id", studioId);
    if (!studioId) return;
  }

  await admin.from("subscriptions").upsert({
    user_id: plan === "studio" ? null : userId,
    studio_id: plan === "studio" ? studioId : null,
    plan, status: STATUS[sub.status] ?? "incomplete", provider: "stripe",
    provider_customer_id: String(sub.customer), provider_sub_id: sub.id,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "provider_sub_id" });
}
