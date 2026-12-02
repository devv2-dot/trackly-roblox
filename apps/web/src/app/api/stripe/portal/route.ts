import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sameOrigin, stripe } from "@/lib/stripe";
import { siteUrl } from "@/lib/env";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", siteUrl), 303);
  const admin = createAdminClient();
  // Abonnement perso, ou abonnement Studio si l'utilisateur en est owner
  const { data: own } = await admin.from("subscriptions").select("provider_customer_id").eq("user_id", user.id).not("provider_customer_id", "is", null).limit(1).maybeSingle();
  let customer = own?.provider_customer_id;
  if (!customer) {
    const { data: studio } = await admin.from("studios").select("id").eq("owner_id", user.id).maybeSingle();
    if (studio) customer = (await admin.from("subscriptions").select("provider_customer_id").eq("studio_id", studio.id).limit(1).maybeSingle()).data?.provider_customer_id;
  }
  if (!customer) return NextResponse.redirect(new URL("/settings/billing", siteUrl), 303);
  const portal = await stripe().billingPortal.sessions.create({ customer, return_url: `${siteUrl}/settings/billing` });
  return NextResponse.redirect(portal.url, 303);
}
