import { Badge } from "@/components/ui/badge";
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
    <Badge variant={kind} title={detail ?? meta.description} className={className}>
      <span className="font-mono text-[10px] font-semibold" aria-hidden>
        {meta.letter}
      </span>
      <span className="capitalize">{meta.label}</span>
    </Badge>
  );
}
