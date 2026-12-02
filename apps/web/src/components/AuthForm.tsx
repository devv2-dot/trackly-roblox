"use client";
import { useActionState } from "react";
import type { ActionState } from "@/lib/safe";
import { Button } from "@/components/ui";

type Field = { name: string; label: string; type?: string; autoComplete?: string; placeholder?: string };

export function AuthForm({ action, fields, submit, hidden }: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  fields: Field[]; submit: string; hidden?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  if (state?.ok) return <div className="rounded-lg border border-up/30 bg-up/10 p-3 text-sm text-up">{state.ok}</div>;
  return (
    <form action={formAction} className="space-y-4">
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {fields.map((f) => (
        <div key={f.name}>
          <label className="label" htmlFor={f.name}>{f.label}</label>
          <input id={f.name} name={f.name} type={f.type ?? "text"} autoComplete={f.autoComplete} placeholder={f.placeholder} required className="input" />
        </div>
      ))}
      {state?.error && <p className="text-sm text-down" role="alert">{state.error}</p>}
      <Button variant="primary" className="w-full" disabled={pending}>{pending ? "…" : submit}</Button>
    </form>
  );
}
