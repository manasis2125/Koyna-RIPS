"use client";

import { Button } from "@/components/ui/button";
import { inviteAdmin, removeAdmin, type ChangeState } from "@/lib/admin/actions";
import { useActionState, useState } from "react";

function Result({ state }: { state: ChangeState | null }) {
  if (!state) return null;
  return <p role="status" className={state.ok ? "text-sm text-ok" : "text-sm text-destructive"}>{state.message}</p>;
}

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteAdmin, null);
  return (
    <form action={action} className="space-y-2">
      <label htmlFor="invite-email" className="block text-sm font-medium">Google account email</label>
      <div className="flex flex-wrap gap-2">
        <input
          id="invite-email" name="email" type="email" required autoComplete="off"
          className="h-9 w-full max-w-sm rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="submit" disabled={pending}>{pending ? "Inviting…" : "Invite admin"}</Button>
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
