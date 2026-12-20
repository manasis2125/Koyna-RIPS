"use client";

import { REFRESH_MS } from "@/lib/ui";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Refetches the page's data while it is open and visible, so a new reading appears without a reload. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const go = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < REFRESH_MS) return;
      last = Date.now();
      router.refresh();
    };
    const t = setInterval(go, REFRESH_MS);
    document.addEventListener("visibilitychange", go);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, [router]);
  return null;
}
