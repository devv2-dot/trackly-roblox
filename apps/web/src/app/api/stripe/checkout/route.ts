import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRICE_FOR, sameOrigin, stripe } from "@/lib/stripe";
import { siteUrl } from "@/lib/env";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", siteUrl), 303);

  const form = await req.formData();
  const plan = z.enum(["pro", "max", "studio"]).safeParse(form.get("plan"));
  if (!plan.success || !PRICE_FOR[plan.data]) return NextResponse.redirect(new URL("/settings/billing", siteUrl), 303);

  const admin = createAdminClient();
  const { data: existing } = await admin.from("subscriptions").select("provider_customer_id, status").eq("user_id", user.id)
    .not("provider_customer_id", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (existing && ["active", "trialing", "past_due"].includes(existing.status)) {
    return NextResponse.redirect(new URL("/settings/billing", siteUrl), 303); // changement d'offre via le portail
  }
  if (plan.data === "studio") {
    const { data: member } = await admin.from("studio_members").select("studio_id").eq("user_id", user.id).limit(1);
    if (member?.length) return NextResponse.redirect(new URL("/studio", siteUrl), 303);
  }

  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: PRICE_FOR[plan.data]!, quantity: 1 }],
    customer: existing?.provider_customer_id ?? undefined,
    customer_email: existing?.provider_customer_id ? undefined : user.email,
    client_reference_id: user.id,
    metadata: { user_id: user.id, plan: plan.data },
    subscription_data: { metadata: { user_id: user.id, plan: plan.data } },
    automatic_tax: { enabled: process.env.STRIPE_AUTOMATIC_TAX === "1" },
    allow_promotion_codes: true,
    success_url: `${siteUrl}/settings/billing?status=success`,
    cancel_url: `${siteUrl}/settings/billing`,
  });
  return NextResponse.redirect(session.url!, 303);
}
