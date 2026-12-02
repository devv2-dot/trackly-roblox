"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { buildIdeaQuery } from "@/lib/terms";
import { LIMITS } from "@/lib/plans";
import type { ActionState } from "@/lib/safe";

const schema = z.object({
  query: z.string().trim().min(3, "3 caractères minimum").max(120),
  platform: z.enum(["roblox", "steam"]),
});

export async function runIdeaCheck(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (!s.plan) return { error: "Un abonnement est nécessaire." };
  const p = schema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0].message };
  const q = buildIdeaQuery(p.data.query);
  if (!q) return { error: "Décris ton idée avec au moins un mot clé (ex. « Steal a Car »)." };

  // Quota, analyse et enregistrement : faits par la base (fonction sécurisée, résultat non falsifiable).
  const { data: id, error } = await s.supabase.rpc("run_idea_check", {
    p_query: p.data.query, p_groups: q.groups, p_min: q.min, p_platform: p.data.platform,
  });
  if (error) {
    if (error.message.includes("QUOTA_EXCEEDED")) return { error: `Limite atteinte (${LIMITS[s.plan].ideaChecksPerDay} analyses par jour avec ton offre).` };
    if (error.message.includes("PLAN_REQUIRED")) return { error: "Un abonnement est nécessaire." };
    return { error: "Analyse impossible pour le moment." };
  }
  redirect(`/idea-checker?id=${id}`);
}
