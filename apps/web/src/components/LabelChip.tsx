/** Measured (CWC) is drawn solid, derived (our water balance) dashed: the same convention as the chart. */
export function LabelChip({ label }: { label: string }) {
  const derived = label === "derived";
  return (
    <span
      className={
        derived
          ? "inline-block rounded-sm border border-dashed border-accent px-1.5 py-px text-[11px] font-medium uppercase tracking-wide text-accent"
          : "inline-block rounded-sm border border-accent bg-accent px-1.5 py-px text-[11px] font-medium uppercase tracking-wide text-white"
      }
    >
      {label}
    </span>
  );
}
