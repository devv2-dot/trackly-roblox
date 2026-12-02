"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { LIMITS } from "@/lib/plans";

const refSchema = z.object({
  ref_type: z.enum(["game", "niche", "idea_check"]),
  ref_id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  target: z.enum(["personal", "studio"]).default("personal"),
});

/** Ajoute un jeu / une niche / un résultat Idea Checker au Workspace (sous forme de note liée). */
export async function saveToWorkspace(form: FormData) {
  const s = await requireSession();
  const p = refSchema.safeParse(Object.fromEntries(form));
  if (!p.success || !s.plan) return;
  const ws = p.data.target === "studio" ? s.studioWorkspace?.id : s.personalWorkspaceId;
  if (!ws) return;
  const { data: note } = await s.supabase.from("notes")
    .insert({ workspace_id: ws, title: p.data.title, content: { md: "" } }).select("id").single();
  if (note) await s.supabase.from("note_refs").insert({ note_id: note.id, ref_type: p.data.ref_type, ref_id: p.data.ref_id });
  revalidatePath("/workspace");
}

export async function toggleTrack(form: FormData) {
  const s = await requireSession();
  const gameId = z.string().uuid().safeParse(form.get("game_id"));
  const target = form.get("target") === "studio" ? s.studioWorkspace?.id : s.personalWorkspaceId;
  if (!gameId.success || !target || !s.plan) return;
  const { data: existing } = await s.supabase.from("tracked_games").select("game_id").eq("workspace_id", target).eq("game_id", gameId.data).maybeSingle();
  if (existing) {
    await s.supabase.from("tracked_games").delete().eq("workspace_id", target).eq("game_id", gameId.data);
  } else {
    const { count } = await s.supabase.from("tracked_games").select("game_id", { count: "exact", head: true }).eq("workspace_id", target);
    if ((count ?? 0) >= LIMITS[s.plan].trackedGames) return;
    await s.supabase.from("tracked_games").insert({ workspace_id: target, game_id: gameId.data });
  }
  revalidatePath(`/games/${gameId.data}`);
  revalidatePath("/games");
}
