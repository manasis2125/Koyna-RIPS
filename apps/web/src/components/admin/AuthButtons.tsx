"use client";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { useState } from "react";

const FAILED = "Google sign-in could not start. Try again in a moment.";

export function GoogleSignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const origin = window.location.origin;
      const r = await authClient.signIn.social({
        provider: "google", callbackURL: `${origin}/admin`, errorCallbackURL: `${origin}/login?error=google`,
      });
      if (r.error) throw new Error("sign-in refused");
    } catch {
      setError(FAILED);
      setBusy(false);
    }
  };
  return (
    <div>
      <Button type="button" onClick={signIn} disabled={busy} className="w-full">
        {busy ? "Opening Google…" : "Sign in with Google"}
      </Button>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

export function SignOut() {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const signOut = async () => {
    setState("busy");
    try {
      const r = await authClient.signOut();
      if (r.error) throw new Error("sign-out refused");
      window.location.assign("/login");
    } catch {
      setState("failed");
    }
  };
  return (
    <Button type="button" variant="outline" size="sm" onClick={signOut} disabled={state === "busy"}>
      {state === "failed" ? "Sign-out failed, try again" : "Sign out"}
    </Button>
  );
}
