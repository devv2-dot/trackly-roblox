"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/auth";

const uuid = z.string().uuid();
const opt = (v: FormDataEntryValue | null) => (v && String(v).length ? String(v) : null);

async function ctx(form: FormData) {
  const s = await requireSession();
  const wsKey = form.get("ws") === "studio" ? "studio" : "personal";
  const ws = wsKey === "studio" ? s.studioWorkspace?.id : s.personalWorkspaceId;
  if (!ws || !s.plan) throw new Error("NO_WORKSPACE");
  return { s, ws, wsKey };
}
const back = (wsKey: string, extra = "") => { revalidatePath("/workspace"); redirect(`/workspace?ws=${wsKey}${extra}`); };

export async function createFolder(form: FormData) {
  const { s, ws, wsKey } = await ctx(form);
  const name = z.string().trim().min(1).max(80).safeParse(form.get("name"));
  const parent = opt(form.get("parent_id"));
  if (!name.success || (parent && !uuid.safeParse(parent).success)) return;
  await s.supabase.from("folders").insert({ workspace_id: ws, name: name.data, parent_id: parent });
  back(wsKey);
}

export async function deleteFolder(form: FormData) {
  const { s, wsKey } = await ctx(form);
  await s.supabase.from("folders").delete().eq("id", uuid.parse(form.get("id")));
  back(wsKey);
}

export async function createNote(form: FormData) {
  const { s, ws, wsKey } = await ctx(form);
  const folder = opt(form.get("folder_id"));
  const { data } = await s.supabase.from("notes").insert({
    workspace_id: ws, title: "Nouvelle note", content: { md: "" }, folder_id: folder && uuid.safeParse(folder).success ? folder : null,
  }).select("id").single();
  back(wsKey, data ? `&note=${data.id}` : "");
}

export async function updateNote(form: FormData) {
  const { s, wsKey } = await ctx(form);
  const p = z.object({
    id: uuid, title: z.string().trim().max(200), md: z.string().max(100_000),
    folder_id: z.string().optional(),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return;
  const folder = p.data.folder_id && uuid.safeParse(p.data.folder_id).success ? p.data.folder_id : null;
  await s.supabase.from("notes").update({ title: p.data.title || "Sans titre", content: { md: p.data.md }, folder_id: folder }).eq("id", p.data.id);
  const tagIds = form.getAll("tag").map(String).filter((t) => uuid.safeParse(t).success);
  await s.supabase.from("note_tags").delete().eq("note_id", p.data.id);
  if (tagIds.length) await s.supabase.from("note_tags").insert(tagIds.map((tag_id) => ({ note_id: p.data.id, tag_id })));
  back(wsKey, `&note=${p.data.id}`);
}

export async function noteFlag(form: FormData) {
  const { s, wsKey } = await ctx(form);
  const id = uuid.parse(form.get("id"));
  const flag = form.get("flag");
  if (flag === "favorite") await s.supabase.from("notes").update({ is_favorite: form.get("value") === "true" }).eq("id", id);
  if (flag === "archive") await s.supabase.from("notes").update({ archived_at: form.get("value") === "true" ? new Date().toISOString() : null }).eq("id", id);
  back(wsKey, `&note=${id}`);
}

export async function deleteNote(form: FormData) {
  const { s, wsKey } = await ctx(form);
  await s.supabase.from("notes").delete().eq("id", uuid.parse(form.get("id")));
  back(wsKey);
}

export async function createTag(form: FormData) {
  const { s, ws, wsKey } = await ctx(form);
  const p = z.object({ name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) }).safeParse(Object.fromEntries(form));
  if (!p.success) return;
  await s.supabase.from("tags").insert({ workspace_id: ws, name: p.data.name, color: p.data.color });
  back(wsKey);
}

export async function deleteTag(form: FormData) {
  const { s, wsKey } = await ctx(form);
  await s.supabase.from("tags").delete().eq("id", uuid.parse(form.get("id")));
  back(wsKey);
}
