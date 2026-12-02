import Link from "next/link";
import { Folder, FolderPlus, Plus, Star, Archive, Trash2, Search, Tag as TagIcon, ExternalLink } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Button, Card, Empty, PageHeader, PlanGate, cn } from "@/components/ui";
import { NoteEditor } from "@/components/NoteEditor";
import { createFolder, createNote, createTag, deleteFolder, deleteNote, deleteTag, noteFlag } from "./actions";
import { ago } from "@/lib/format";

export const metadata = { title: "Workspace" };

type SP = { ws?: string; folder?: string; tag?: string; fav?: string; archived?: string; q?: string; note?: string };
type FolderRow = { id: string; name: string; parent_id: string | null };

export default async function Workspace({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const { supabase: db, plan, studioWorkspace, personalWorkspaceId, user } = s;
  if (!plan) return <><PageHeader title="Workspace" /><PlanGate need="pro" feature="Le Workspace" /></>;

  const wsKey = sp.ws === "studio" && studioWorkspace ? "studio" : "personal";
  const wsId = wsKey === "studio" ? studioWorkspace!.id : personalWorkspaceId!;
  let readOnly = false;
  if (wsKey === "studio") {
    const { data: me } = await db.from("studio_members").select("role").eq("studio_id", studioWorkspace!.studio_id).eq("user_id", user.id).maybeSingle();
    readOnly = me?.role === "viewer";
  }

  let nq = db.from("notes").select("id, title, folder_id, is_favorite, archived_at, updated_at, note_tags(tag_id)").eq("workspace_id", wsId);
  nq = sp.archived === "1" ? nq.not("archived_at", "is", null) : nq.is("archived_at", null);
  if (sp.folder) nq = nq.eq("folder_id", sp.folder);
  if (sp.fav === "1") nq = nq.eq("is_favorite", true);
  if (sp.q) nq = nq.ilike("title", `%${sp.q.slice(0, 80).replace(/[%_\\]/g, (c) => "\\" + c)}%`);
  const [{ data: folders }, { data: tags }, { data: notesRaw }, { data: current }] = await Promise.all([
    db.from("folders").select("id, name, parent_id").eq("workspace_id", wsId).order("name"),
    db.from("tags").select("id, name, color").eq("workspace_id", wsId).order("name"),
    nq.order("updated_at", { ascending: false }).limit(200),
    sp.note ? db.from("notes").select("id, title, content, folder_id, is_favorite, archived_at, note_tags(tag_id), note_refs(ref_type, ref_id)").eq("id", sp.note).eq("workspace_id", wsId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const notes = (notesRaw ?? []).filter((n) => !sp.tag || n.note_tags.some((t: { tag_id: string }) => t.tag_id === sp.tag));
  const q = (o: Partial<SP>) => `/workspace?${new URLSearchParams(Object.entries({ ws: wsKey, folder: sp.folder, tag: sp.tag, fav: sp.fav, archived: sp.archived, q: sp.q, ...o }).filter(([, v]) => v) as [string, string][])}`;
  const tree = (parent: string | null, depth = 0): React.ReactNode => (folders as FolderRow[] ?? []).filter((f) => f.parent_id === parent).map((f) => (
    <div key={f.id}>
      <div className="group flex items-center" style={{ paddingLeft: depth * 12 }}>
        <Link href={q({ folder: f.id, note: undefined })} className={cn("flex flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm", sp.folder === f.id ? "bg-card-2 text-fg" : "text-muted hover:text-fg")}>
          <Folder className="size-3.5" />{f.name}</Link>
        {!readOnly && <form action={deleteFolder} className="hidden group-hover:block"><input type="hidden" name="id" value={f.id} /><input type="hidden" name="ws" value={wsKey} /><button className="p-1 text-faint hover:text-down" title="Supprimer le dossier (les notes restent)"><Trash2 className="size-3" /></button></form>}
      </div>
      {tree(f.id, depth + 1)}
    </div>
  ));
  const refs = (current?.note_refs ?? []) as { ref_type: string; ref_id: string }[];

  return (
    <>
      <PageHeader title="Workspace" description={wsKey === "studio" ? `Espace partagé du Studio ${studioWorkspace!.name}${readOnly ? " (lecture seule : rôle Viewer)" : ""}` : "Ton espace privé : jamais visible par les membres de ton Studio."}
        actions={studioWorkspace && (
          <div className="flex rounded-lg border border-line p-0.5 text-sm">
            <Link href="/workspace?ws=personal" className={cn("rounded-md px-3 py-1.5", wsKey === "personal" ? "bg-card-2" : "text-muted")}>Personnel</Link>
            <Link href="/workspace?ws=studio" className={cn("rounded-md px-3 py-1.5", wsKey === "studio" ? "bg-card-2" : "text-muted")}>Studio</Link>
          </div>
        )} />
      <div className="grid gap-4 lg:grid-cols-[220px_280px_1fr]">
        <Card className="h-fit p-3">
          <div className="space-y-0.5">
            <Link href={q({ folder: undefined, fav: undefined, archived: undefined, tag: undefined })} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-sm", !sp.folder && !sp.fav && !sp.archived && !sp.tag ? "bg-card-2" : "text-muted hover:text-fg")}>Toutes les notes</Link>
            <Link href={q({ fav: "1", folder: undefined, archived: undefined })} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-sm", sp.fav ? "bg-card-2" : "text-muted hover:text-fg")}><Star className="size-3.5" />Favoris</Link>
            <Link href={q({ archived: "1", folder: undefined, fav: undefined })} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-sm", sp.archived ? "bg-card-2" : "text-muted hover:text-fg")}><Archive className="size-3.5" />Archives</Link>
          </div>
          <div className="mb-1 mt-4 px-2 text-[11px] uppercase tracking-wider text-faint">Dossiers</div>
          {tree(null)}
          {!readOnly && (
            <form action={createFolder} className="mt-2 flex gap-1">
              <input type="hidden" name="ws" value={wsKey} /><input type="hidden" name="parent_id" value={sp.folder ?? ""} />
              <input name="name" required maxLength={80} placeholder={sp.folder ? "Sous-dossier…" : "Nouveau dossier…"} className="input py-1 text-xs" />
              <button className="rounded-md border border-line px-2 text-muted hover:text-fg"><FolderPlus className="size-3.5" /></button>
            </form>
          )}
          <div className="mb-1 mt-4 px-2 text-[11px] uppercase tracking-wider text-faint">Tags</div>
          {(tags ?? []).map((t) => (
            <div key={t.id} className="group flex items-center">
              <Link href={q({ tag: sp.tag === t.id ? undefined : t.id })} className={cn("flex flex-1 items-center gap-2 rounded-md px-2 py-1 text-sm", sp.tag === t.id ? "bg-card-2" : "text-muted hover:text-fg")}>
                <span className="size-2 rounded-full" style={{ background: t.color }} />{t.name}</Link>
              {!readOnly && <form action={deleteTag} className="hidden group-hover:block"><input type="hidden" name="id" value={t.id} /><input type="hidden" name="ws" value={wsKey} /><button className="p-1 text-faint hover:text-down"><Trash2 className="size-3" /></button></form>}
            </div>
          ))}
          {!readOnly && (
            <form action={createTag} className="mt-2 flex gap-1">
              <input type="hidden" name="ws" value={wsKey} />
              <input name="name" required maxLength={40} placeholder="Nouveau tag…" className="input py-1 text-xs" />
              <input name="color" type="color" defaultValue="#7b8cff" className="h-7 w-8 shrink-0 cursor-pointer rounded border border-line bg-panel" />
              <button className="rounded-md border border-line px-2 text-muted hover:text-fg"><TagIcon className="size-3.5" /></button>
            </form>
          )}
        </Card>

        <Card className="h-fit">
          <div className="flex gap-2 border-b border-line p-3">
            <form className="relative flex-1"><input type="hidden" name="ws" value={wsKey} />{sp.folder && <input type="hidden" name="folder" value={sp.folder} />}
              <Search className="absolute left-2.5 top-2.5 size-3.5 text-faint" /><input name="q" defaultValue={sp.q} placeholder="Rechercher…" className="input py-1.5 pl-8 text-sm" /></form>
            {!readOnly && <form action={createNote}><input type="hidden" name="ws" value={wsKey} /><input type="hidden" name="folder_id" value={sp.folder ?? ""} /><Button variant="accent" className="px-2.5" title="Nouvelle note"><Plus className="size-4" /></Button></form>}
          </div>
          {notes.length === 0 ? <Empty title="Aucune note">Ajoute aussi des jeux, niches ou analyses depuis leurs pages avec le bouton « Workspace ».</Empty> : (
            <ul className="max-h-[70vh] overflow-y-auto">{notes.map((n) => (
              <li key={n.id}><Link href={q({ note: n.id })} className={cn("block border-b border-line/60 px-4 py-2.5 last:border-0", sp.note === n.id ? "bg-card-2" : "hover:bg-card-2")}>
                <div className="flex items-center gap-1.5 truncate text-sm">{n.is_favorite && <Star className="size-3 shrink-0 fill-warn text-warn" />}{n.title}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-faint">{ago(n.updated_at)}
                  {n.note_tags.map((nt: { tag_id: string }) => { const t = tags?.find((x) => x.id === nt.tag_id); return t ? <span key={t.id} className="size-1.5 rounded-full" style={{ background: t.color }} /> : null; })}</div>
              </Link></li>
            ))}</ul>
          )}
        </Card>

        <Card className="min-h-[480px]">
          {!current ? <Empty icon={<Folder className="size-6" />} title="Sélectionne ou crée une note" /> : (<>
            <div className="flex items-center justify-end gap-1 border-b border-line px-3 py-2">
              {refs.map((r) => (
                <Link key={r.ref_id} href={r.ref_type === "game" ? `/games/${r.ref_id}` : r.ref_type === "idea_check" ? `/idea-checker?id=${r.ref_id}` : "/explorer?tab=niches"}
                  className="mr-auto inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-2 py-1 text-xs text-accent-2">
                  {{ game: "Jeu lié", niche: "Niche liée", idea_check: "Analyse liée" }[r.ref_type]}<ExternalLink className="size-3" /></Link>
              ))}
              {!readOnly && (<>
                <form action={noteFlag}><input type="hidden" name="id" value={current.id} /><input type="hidden" name="ws" value={wsKey} /><input type="hidden" name="flag" value="favorite" /><input type="hidden" name="value" value={String(!current.is_favorite)} />
                  <button className="rounded-md p-1.5 text-muted hover:bg-card-2" title="Favori"><Star className={cn("size-4", current.is_favorite && "fill-warn text-warn")} /></button></form>
                <form action={noteFlag}><input type="hidden" name="id" value={current.id} /><input type="hidden" name="ws" value={wsKey} /><input type="hidden" name="flag" value="archive" /><input type="hidden" name="value" value={String(!current.archived_at)} />
                  <button className="rounded-md p-1.5 text-muted hover:bg-card-2" title={current.archived_at ? "Désarchiver" : "Archiver"}><Archive className="size-4" /></button></form>
                <form action={deleteNote}><input type="hidden" name="id" value={current.id} /><input type="hidden" name="ws" value={wsKey} />
                  <button className="rounded-md p-1.5 text-muted hover:bg-down/10 hover:text-down" title="Supprimer définitivement"><Trash2 className="size-4" /></button></form>
              </>)}
            </div>
            <NoteEditor key={current.id} ws={wsKey} readOnly={readOnly} folders={(folders ?? []) as FolderRow[]} tags={tags ?? []}
              noteTagIds={current.note_tags.map((t: { tag_id: string }) => t.tag_id)}
              note={{ id: current.id, title: current.title, md: (current.content as { md?: string })?.md ?? "", folder_id: current.folder_id }} />
          </>)}
        </Card>
      </div>
    </>
  );
}
