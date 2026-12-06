import { loadDaily } from "@/lib/data/reservoir";
import { ageDays, dayShort } from "@/lib/format";
import { classifyFreshness } from "@koyna/observability";
import Link from "next/link";

const DOT = {
  fresh: "bg-ok",
  stale: "bg-warn",
  critical: "bg-danger",
  unknown: "bg-ink-3",
} as const;

/**
 * Data age, always visible in the header. This is the single most important honesty signal on the site:
 * a reader should never have to guess whether a number is current.
 */
export function FreshnessPill() {
  const table = loadDaily();
  const latest = table?.rows.filter((r) => r.levelM !== null).at(-1) ?? null;
  const days = ageDays(latest?.date ?? null);
  const state = classifyFreshness(days === null ? null : days * 86_400);

  const label =
    state === "unknown"
      ? "No data"
      : state === "fresh"
        ? `Current · ${dayShort(latest!.date)}`
        : `${days} ${days === 1 ? "day" : "days"} old`;

  return (
    <Link
      href="/about#status"
      className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[11.5px] whitespace-nowrap text-ink-2 transition-colors hover:border-line-strong"
      title={
        state === "fresh"
          ? "The newest observation is within one daily CWC cycle."
          : "The newest observation is older than one daily CWC cycle. Figures are not live."
      }
    >
      <span aria-hidden className={`size-1.5 rounded-full ${DOT[state]}`} />
      <span className="hidden sm:inline">Data</span>
      <span className="font-medium">{label}</span>
    </Link>
  );
}
