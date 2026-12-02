"use client";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui";
import { updateNote } from "@/app/(app)/workspace/actions";

type Tag = { id: string; name: string; color: string };

export function NoteEditor({ note, ws, folders, tags, noteTagIds, readOnly }: {
  note: { id: string; title: string; md: string; folder_id: string | null };
  ws: string; folders: { id: string; name: string }[]; tags: Tag[]; noteTagIds: string[]; readOnly: boolean;
}) {
  const [preview, setPreview] = useState(readOnly || note.md.length > 0);
  const [md, setMd] = useState(note.md);
  return (
    <form action={updateNote} className="flex h-full flex-col">
      <input type="hidden" name="id" value={note.id} /><input type="hidden" name="ws" value={ws} />
      <input name="title" defaultValue={note.title} readOnly={readOnly} maxLength={200} className="border-b border-line bg-transparent px-5 py-4 text-lg font-semibold outline-none" />
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-2 text-xs">
        <select name="folder_id" defaultValue={note.folder_id ?? ""} disabled={readOnly} className="rounded-md border border-line bg-panel px-2 py-1">
          <option value="">Sans dossier</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        {tags.map((t) => (
          <label key={t.id} className="flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" name="tag" value={t.id} defaultChecked={noteTagIds.includes(t.id)} disabled={readOnly} className="accent-[#7b8cff]" />
            <span className="size-2 rounded-full" style={{ background: t.color }} />{t.name}
          </label>
        ))}
        {!readOnly && (
          <div className="ml-auto flex gap-1 rounded-md border border-line p-0.5">
            <button type="button" onClick={() => setPreview(false)} className={`rounded px-2 py-0.5 ${!preview ? "bg-card-2 text-fg" : "text-muted"}`}>Éditer</button>
            <button type="button" onClick={() => setPreview(true)} className={`rounded px-2 py-0.5 ${preview ? "bg-card-2 text-fg" : "text-muted"}`}>Aperçu</button>
          </div>
        )}
      </div>
      <textarea name="md" value={md} onChange={(e) => setMd(e.target.value)} maxLength={100000} hidden={preview}
        placeholder={"Écris en Markdown : # titre, **gras**, - liste, [lien](https://…), ![image](https://…)"}
        className="min-h-[360px] flex-1 resize-none bg-transparent px-5 py-4 font-mono text-sm outline-none" />
      {preview && (
        <div className="prose-note min-h-[360px] flex-1 px-5 py-4 text-sm">
          {md ? <ReactMarkdown urlTransform={(u) => (/^(https?:|\/|#|mailto:)/i.test(u) ? u : "")}
            components={{ a: (p) => <a {...p} target="_blank" rel="noopener noreferrer nofollow" />, img: (p) => (typeof p.src === "string" && p.src.startsWith("https://") ? <img src={p.src} alt={p.alt ?? ""} loading="lazy" referrerPolicy="no-referrer" /> : null) }}>
            {md}</ReactMarkdown> : <span className="text-faint">Note vide.</span>}
        </div>
      )}
      {!readOnly && <div className="flex justify-end border-t border-line px-5 py-3"><Button variant="accent">Enregistrer</Button></div>}
    </form>
  );
}
