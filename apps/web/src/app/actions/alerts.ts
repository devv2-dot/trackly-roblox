"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { hasPlan } from "@/lib/plans";

const schema = z.object({
  kind: z.enum(["players_above", "players_below", "growth_above", "drop_above", "niche_accelerating", "new_competitor"]),
  game_id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  niche_id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  threshold: z.coerce.number().min(0).max(100_000_000),
  channel: z.enum(["in_app", "email", "both"]),
});

export async function createAlert(form: FormData) {
  const s = await requireSession();
  if (!hasPlan(s.plan, "max")) return;
  const p = schema.safeParse(Object.fromEntries(form));
  if (!p.success) return;
  const gameKinds = ["players_above", "players_below", "growth_above", "drop_above"];
  if (gameKinds.includes(p.data.kind) ? !p.data.game_id : !p.data.niche_id) return;
  await s.supabase.from("alert_rules").insert({
    user_id: s.user.id, kind: p.data.kind, threshold: p.data.threshold, channel: p.data.channel,
    game_id: gameKinds.includes(p.data.kind) ? p.data.game_id : null,
    niche_id: gameKinds.includes(p.data.kind) ? null : p.data.niche_id,
  });
  revalidatePath("/settings/alerts");
  if (p.data.game_id) revalidatePath(`/games/${p.data.game_id}`);
}

export async function toggleAlert(form: FormData) {
  const s = await requireSession();
  const id = z.string().uuid().parse(form.get("id"));
  await s.supabase.from("alert_rules").update({ enabled: form.get("enabled") === "true" }).eq("id", id);
  revalidatePath("/settings/alerts");
}

export async function deleteAlert(form: FormData) {
  const s = await requireSession();
  const id = z.string().uuid().parse(form.get("id"));
  await s.supabase.from("alert_rules").delete().eq("id", id);
  revalidatePath("/settings/alerts");
}
