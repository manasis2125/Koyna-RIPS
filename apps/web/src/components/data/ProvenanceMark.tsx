import { PROVENANCE, type Provenance } from "@/lib/provenance";

/** What kind of number this is, as a shape and a word: filled = measured, ring = derived, dotted ring = forecast. */
export function ProvenanceMark({ kind, text }: { kind: Provenance; text?: string }) {
  return <span className={`mark mark-${kind}`} title={PROVENANCE[kind].description}>{text ?? PROVENANCE[kind].label}</span>;
}
