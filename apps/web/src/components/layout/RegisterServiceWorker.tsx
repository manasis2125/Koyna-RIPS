"use client";

import { useEffect } from "react";

/** Installs the offline-safe worker on the public site (see lib/pwa.ts). Never in development, where it would cache dev builds. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
