import { Badge } from "@/components/ui/badge";
import { loadDaily } from "@/lib/data/reservoir";
import { ageDays, dayShort } from "@/lib/format";
import { classifyFreshness } from "@koyna/observability";
import Link from "next/link";

export interface FreshnessSnapshot {
  state: "fresh" | "stale" | "critical" | "unknown";
  label: string;
  latestDate: string | null;
  daysOld: number | null;
}

export function getFreshnessSnapshot(): FreshnessSnapshot {
  const table = loadDaily();
  const latest = table?.rows.filter((r) => r.levelM !== null).at(-1) ?? null;
  const days = ageDays(latest?.date ?? null);
  const state = classifyFreshness(days === null ? null : days * 86_400);
  const label =
    state === "unknown"
      ? "No CWC data"
      : state === "fresh"
        ? `Live · ${dayShort(latest!.date)}`
        : `${dayShort(latest!.date)} (${days}d old)`;
  return { state, label, latestDate: latest?.date ?? null, daysOld: days };
}

export function FreshnessPill() {
  const snap = getFreshnessSnapshot();
  const variant =
    snap.state === "fresh"
      ? "ok"
      : snap.state === "stale"
        ? "warn"
        : snap.state === "critical"
          ? "destructive"
          : "outline";

  return (
    <Link href="/about#status" title="Dataset freshness and ingest status">
      <Badge variant={variant} className="gap-1.5 py-1">
        <span
          aria-hidden
          className={
            snap.state === "fresh"
              ? "size-1.5 rounded-full bg-ok"
              : snap.state === "stale"
                ? "size-1.5 rounded-full bg-warn"
                : snap.state === "critical"
                  ? "size-1.5 rounded-full bg-destructive"
                  : "size-1.5 rounded-full bg-muted-foreground"
          }
        />
        <span>{snap.label}</span>
      </Badge>
    </Link>
  );
}
