"use client";
import { useActionState } from "react";
import { runIdeaCheck } from "@/app/(app)/idea-checker/actions";
import { Button } from "@/components/ui";

export function IdeaForm({ defaultPlatform = "roblox" }: { defaultPlatform?: "roblox" | "steam" }) {
  const [state, action, pending] = useActionState(runIdeaCheck, undefined);
  return (
    <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex-1">
        <label className="label" htmlFor="query">Ton idée de jeu (en anglais, comme un titre)</label>
        <input id="query" name="query" required maxLength={120} placeholder="ex. Steal a Car, Anime Tower Defense, Fishing Simulator…" className="input" />
      </div>
      <fieldset className="flex rounded-lg border border-line bg-panel p-0.5 text-sm">
        <legend className="sr-only">Plateforme</legend>
        {(["roblox", "steam"] as const).map((p) => (
          <label key={p} className="cursor-pointer rounded-md px-3.5 py-1.5 has-[:checked]:bg-card-2 has-[:checked]:text-fg text-muted">
            <input type="radio" name="platform" value={p} defaultChecked={p === defaultPlatform} className="sr-only" />{p === "roblox" ? "Roblox" : "Steam"}
          </label>
        ))}
      </fieldset>
      <Button variant="accent" disabled={pending}>{pending ? "Analyse…" : "Analyser"}</Button>
      {state?.error && <p className="text-sm text-down sm:basis-full">{state.error}</p>}
    </form>
  );
}
