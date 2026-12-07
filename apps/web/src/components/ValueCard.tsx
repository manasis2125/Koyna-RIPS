import type { ReactNode } from "react";
import { formatDay, MISSING } from "../lib/format.js";
import { LabelChip } from "./LabelChip.js";

export interface ValueCardProps {
  title: string;
  label: string;
  values: Array<{ value: string; unit: string }>;
  day: string;
  qc: string | null;
  children?: ReactNode;
}

/** One quantity with its label, CWC day and QC provenance. A missing value is shown as missing, never zero. */
export function ValueCard({ title, label, values, day, qc, children }: ValueCardProps) {
  return (
    <section
      className={`flex flex-col gap-2 rounded-sm border bg-paper p-4 ${label === "derived" ? "border-dashed border-accent" : "border-rule"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <LabelChip label={label} />
      </div>
      <div className="flex flex-wrap items-baseline gap-x-4">
        {values.map((v) => (
          <p key={v.unit} className="tabular-nums">
            <span className="text-3xl font-semibold tracking-tight">{v.value}</span>
            {v.value === MISSING ? (
              <span className="ml-1 text-sm text-muted">no reading</span>
            ) : (
              <span className="ml-1 text-sm text-muted">{v.unit}</span>
            )}
          </p>
        ))}
      </div>
      <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-2 text-xs text-muted">
        <dt>CWC day</dt>
        <dd className="tabular-nums">{formatDay(day)}</dd>
        <dt>QC</dt>
        <dd className="break-all">{qc ?? "not reported"}</dd>
      </dl>
      {children}
    </section>
  );
}
