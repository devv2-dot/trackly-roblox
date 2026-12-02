"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { newToken, sha256 } from "@/lib/crypto";
import { hasPlan } from "@/lib/plans";
import { siteUrl } from "@/lib/env";
import type { ActionState } from "@/lib/safe";

export async function updateProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const name = z.string().trim().min(1).max(60).safeParse(form.get("display_name"));
  if (!name.success) return { error: "Nom invalide (1 à 60 caractères)." };
  const { error } = await s.supabase.from("profiles").update({ display_name: name.data }).eq("id", s.user.id);
  revalidatePath("/", "layout");
  return error ? { error: "Mise à jour impossible." } : { ok: "Profil mis à jour." };
}

export async function sendPasswordReset(): Promise<ActionState> {
  const s = await requireSession();
  await s.supabase.auth.resetPasswordForEmail(s.user.email!, { redirectTo: `${siteUrl}/auth/callback?next=/reset-password` });
  return { ok: "Lien envoyé à ton adresse e-mail." };
}

export async function deleteAccount(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (form.get("confirm") !== "SUPPRIMER") return { error: "Tape SUPPRIMER pour confirmer." };
  if (!isAdminConfigured()) return { error: "La suppression de compte nécessite la clé secrète Supabase côté serveur (SUPABASE_SECRET_KEY). En attendant, écris au support." };
  const admin = createAdminClient();
  const { data: owned } = await admin.from("studios").select("id").eq("owner_id", s.user.id).limit(1);
  if (owned?.length) return { error: "Tu es propriétaire d'un Studio : transfère-le ou résilie l'abonnement Studio d'abord." };
  const { error } = await admin.auth.admin.deleteUser(s.user.id);
  if (error) return { error: "Suppression impossible. Contacte le support." };
  await s.supabase.auth.signOut();
  redirect("/");
}

export async function markRead(form: FormData) {
  const s = await requireSession();
  const id = form.get("id");
  const q = s.supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  await (id && z.string().uuid().safeParse(id).success ? q.eq("id", String(id)) : q.eq("user_id", s.user.id));
  revalidatePath("/", "layout");
}

/** Crée un token MCP personnel. Le token clair n'est renvoyé qu'une fois. */
export async function createMcpToken(_: ActionState, form: FormData): Promise<ActionState & { token?: string }> {
  const s = await requireSession();
  if (!hasPlan(s.plan, "max")) return { error: "La connexion Claude est incluse dans Max et Studio." };
  const label = z.string().trim().min(1).max(40).catch("Claude").parse(form.get("label"));
  const token = newToken("trk");
  const { error } = await s.supabase.rpc("create_mcp_token", { p_label: label, p_hash: sha256(token), p_prefix: token.slice(0, 12) });
  if (error) return { error: error.message.includes("TOO_MANY") ? "5 connexions actives maximum. Révoque-en une d'abord." : "Création impossible." };
  revalidatePath("/settings/mcp");
  return { ok: "Connexion créée.", token };
}

export async function revokeMcpToken(form: FormData) {
  const s = await requireSession();
  await s.supabase.from("mcp_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", z.string().uuid().parse(form.get("id")));
  revalidatePath("/settings/mcp");
}
