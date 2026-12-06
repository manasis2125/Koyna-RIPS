import { cn } from "@/lib/cn";
import { PROVENANCE, type Provenance } from "@/lib/provenance";

export function ProvenanceChip({
  kind,
  detail,
  className,
}: {
  kind: Provenance;
  detail?: string;
  className?: string;
}) {
  const meta = PROVENANCE[kind];
  return (
    <span
      title={detail ?? meta.description}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-1.5 py-[1px] text-[10px] leading-4 font-medium whitespace-nowrap",
        meta.chip,
        className,
      )}
    >
      <span className="font-mono text-[10px] font-semibold" aria-hidden>
        {meta.letter}
      </span>
      <span>{meta.label}</span>
    </span>
  );
}
