"use client";

import { Button } from "@/components/ui/button";
import { inviteAdmin, removeAdmin, type ChangeState } from "@/lib/admin/actions";
import { INPUT_CLASS, ROLE_NAME, SELECT_CLASS } from "@/lib/admin/copy";
import type { Role } from "@/lib/admin/types";
import { useActionState, useState } from "react";

function Result({ state }: { state: ChangeState | null }) {
  if (!state) return null;
  return <p role="status" className={state.ok ? "text-sm text-ok" : "text-sm text-destructive"}>{state.message}</p>;
}

export function InviteForm({ roles }: { roles: Role[] }) {
  const [state, action, pending] = useActionState(inviteAdmin, null);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-full max-w-sm text-sm font-medium">Google account email<input name="email" type="email" required autoComplete="off" className={INPUT_CLASS} /></label>
        <label className="w-full max-w-56 text-sm font-medium">Name (optional)<input name="name" autoComplete="off" className={INPUT_CLASS} /></label>
        <label className="text-sm font-medium">Role
          <select name="role" defaultValue={roles.at(-1)} className={SELECT_CLASS}>{roles.map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}</select>
        </label>
        <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add person"}</Button>
      </div>
      <Result state={state} />
    </form>
  );
}

/** Asks once more in place, because removal takes effect on the person's next click. */
export function RemoveForm({ email }: { email: string }) {
  const [asking, setAsking] = useState(false);
  const [state, action, pending] = useActionState(removeAdmin, null);
  if (!asking) {
    return <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)} aria-label={`Remove ${email}`}>Remove</Button>;
  }
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="email" value={email} />
      <Button type="submit" variant="destructive" size="sm" disabled={pending}>{pending ? "Removing…" : "Remove access"}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(false)}>Keep</Button>
      <Result state={state} />
    </form>
  );
}
