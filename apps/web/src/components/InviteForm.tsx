"use client";
import { useActionState } from "react";
import { invite } from "@/app/(app)/studio/actions";
import { Button } from "@/components/ui";

export function InviteForm({ canInviteAdmin }: { canInviteAdmin: boolean }) {
  const [state, action, pending] = useActionState(invite, undefined);
  return (
    <form action={action} className="space-y-2 p-4">
      <div className="flex gap-2">
        <input name="email" type="email" required placeholder="email@exemple.com" className="input" />
        <select name="role" className="input w-32" defaultValue="editor">
          {canInviteAdmin && <option value="admin">Admin</option>}<option value="editor">Editor</option><option value="viewer">Viewer</option>
        </select>
        <Button variant="accent" disabled={pending}>Inviter</Button>
      </div>
      {state?.error && <p className="text-sm text-down">{state.error}</p>}
      {state?.ok && <p className="break-all text-sm text-up">{state.ok}</p>}
    </form>
  );
}
