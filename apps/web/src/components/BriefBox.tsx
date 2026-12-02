"use client";
import { useState } from "react";
import { Check, Copy, ExternalLink, Sparkles } from "lucide-react";
import { Button, Card, CardHeader } from "@/components/ui";

/** Brief prêt à coller dans Claude, Cursor ou l'assistant de Roblox Studio. Rien n'est envoyé à une IA par Trackly. */
export function BriefBox({ title, prompt }: { title: string; prompt: string }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const claudeUrl = `https://claude.ai/new?q=${encodeURIComponent(prompt.slice(0, 6000))}`;
  async function copy() {
    try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setOpen(true); }
  }
  return (
    <Card>
      <CardHeader title={title} icon={<Sparkles className="size-4 text-accent-2" />} sub="Prompt construit avec les données de Trackly, à coller dans ton IA (Claude, Cursor, Roblox Studio Assistant…)."
        action={<div className="flex gap-2">
          <Button onClick={copy} className="px-2.5 py-1.5 text-xs">{copied ? <><Check className="size-3.5 text-up" />Copié</> : <><Copy className="size-3.5" />Copier</>}</Button>
          <a href={claudeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-medium text-white hover:bg-accent-2 hover:text-bg">Ouvrir dans Claude<ExternalLink className="size-3" /></a>
        </div>} />
      <div className="p-4">
        <button onClick={() => setOpen(!open)} className="text-xs text-muted hover:text-fg">{open ? "Masquer le prompt" : "Voir le prompt"}</button>
        {open && <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-panel p-3 font-mono text-xs text-muted">{prompt}</pre>}
      </div>
    </Card>
  );
}
