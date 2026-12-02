"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { newToken, sha256 } from "@/lib/crypto";
import { escapeHtml, sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import type { ActionState } from "@/lib/safe";

const uuid = z.string().uuid();

async function studioCtx() {
  const s = await requireSession();
  if (!s.studioWorkspace) throw new Error("NO_STUDIO");
  const { data: me } = await s.supabase.from("studio_members").select("role").eq("studio_id", s.studioWorkspace.studio_id).eq("user_id", s.user.id).single();
  return { s, studioId: s.studioWorkspace.studio_id, wsId: s.studioWorkspace.id, role: me?.role as "owner" | "admin" | "editor" | "viewer" };
}
const done = () => revalidatePath("/studio");

export async function invite(_: ActionState, form: FormData): Promise<ActionState> {
  const { s, role } = await studioCtx();
  if (role !== "owner" && role !== "admin") return { error: "Seuls les owners et admins peuvent inviter." };
  const p = z.object({ email: z.string().trim().toLowerCase().email().max(254), role: z.enum(["admin", "editor", "viewer"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "E-mail ou rôle invalide." };
  if (p.data.role === "admin" && role !== "owner") return { error: "Seul un owner peut inviter un admin." };

  const token = newToken("inv");
  const { data: inv, error } = await s.supabase.rpc("create_invitation", { p_email: p.data.email, p_role: p.data.role, p_hash: sha256(token) });
  if (error) {
    const m = error.message;
    return { error: m.includes("SEAT_LIMIT") ? "Plus de siège disponible. Ajoute des sièges depuis Abonnement."
      : m.includes("duplicate") || m.includes("23505") ? "Une invitation est déjà en attente pour cette adresse."
      : m.includes("FORBIDDEN") ? "Tu n'as pas le droit d'inviter avec ce rôle." : "Invitation impossible." };
  }
  const studio = { name: (inv as { studio_name: string }).studio_name };
  const link = `${siteUrl}/invite/${token}`;
  const sent = await sendEmail(p.data.email, `Invitation au Studio ${studio.name} sur Trackly`,
    `<p>${escapeHtml(s.profile?.display_name ?? "Un membre")} t'invite à rejoindre le Studio <b>${escapeHtml(studio.name)}</b> sur Trackly (rôle : ${p.data.role}).</p>
     <p><a href="${link}">Accepter l'invitation</a> — lien valable 7 jours.</p>`);
  done();
  return { ok: sent ? `Invitation envoyée à ${p.data.email}.` : `E-mail non configuré : transmets ce lien (valable 7 jours, affiché une seule fois) : ${link}` };
}

export async function revokeInvite(form: FormData) {
  const { s } = await studioCtx();
  await s.supabase.rpc("revoke_invitation", { p_id: uuid.parse(form.get("id")) });
  done();
}

export async function changeRole(form: FormData) {
  const { s, studioId } = await studioCtx();
  const p = z.object({ user_id: uuid, role: z.enum(["owner", "admin", "editor", "viewer"]) }).parse(Object.fromEntries(form));
  // La base refuse toute escalade (trigger guard_member_change + RLS).
  await s.supabase.from("studio_members").update({ role: p.role }).eq("studio_id", studioId).eq("user_id", p.user_id);
  done();
}

export async function removeMember(form: FormData) {
  const { s, studioId } = await studioCtx();
  await s.supabase.from("studio_members").delete().eq("studio_id", studioId).eq("user_id", uuid.parse(form.get("user_id")));
  done();
}

export async function renameStudio(form: FormData) {
  const { s, studioId } = await studioCtx();
  const name = z.string().trim().min(2).max(60).safeParse(form.get("name"));
  if (name.success) await s.supabase.from("studios").update({ name: name.data }).eq("id", studioId);
  done();
}

const taskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  assignee_id: z.string().optional(),
  due_date: z.string().optional(),
});

export async function createTask(form: FormData) {
  const { s, wsId } = await studioCtx();
  const p = taskSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return;
  await s.supabase.from("tasks").insert({
    workspace_id: wsId, title: p.data.title, description: p.data.description || null, priority: p.data.priority,
    assignee_id: p.data.assignee_id && uuid.safeParse(p.data.assignee_id).success ? p.data.assignee_id : null,
    due_date: p.data.due_date && /^\d{4}-\d{2}-\d{2}$/.test(p.data.due_date) ? p.data.due_date : null,
  });
  done();
}

export async function updateTask(form: FormData) {
  const { s } = await studioCtx();
  const id = uuid.parse(form.get("id"));
  const patch: Record<string, unknown> = {};
  const status = z.enum(["todo", "in_progress", "done"]).safeParse(form.get("status"));
  if (status.success) patch.status = status.data;
  const pr = z.enum(["low", "medium", "high", "urgent"]).safeParse(form.get("priority"));
  if (pr.success) patch.priority = pr.data;
  if (form.has("assignee_id")) { const a = String(form.get("assignee_id")); patch.assignee_id = uuid.safeParse(a).success ? a : null; }
  if (form.has("due_date")) { const d = String(form.get("due_date")); patch.due_date = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null; }
  await s.supabase.from("tasks").update(patch).eq("id", id);
  done();
}

export async function deleteTask(form: FormData) {
  const { s } = await studioCtx();
  await s.supabase.from("tasks").delete().eq("id", uuid.parse(form.get("id")));
  done();
}

export async function addComment(form: FormData) {
  const { s } = await studioCtx();
  const p = z.object({ task_id: uuid, body: z.string().trim().min(1).max(5000) }).safeParse(Object.fromEntries(form));
  if (p.success) await s.supabase.from("task_comments").insert(p.data);
  done();
}
