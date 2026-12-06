"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

/** Toggles `data-theme` on <html>. The inline script in the layout applies the saved choice before paint. */
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.dataset.theme === "dark");
    setReady(true);
  }, []);

  const toggle = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("koyna-theme", next);
    } catch {
      // private mode: the toggle still works for this page view
    }
    setDark(!dark);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      className="inline-flex size-8 items-center justify-center rounded-[4px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
    >
      {ready && dark ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
    </button>
  );
}
