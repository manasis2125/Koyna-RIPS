/**
 * The project's visual grammar for data provenance. A number is never rendered without one of these.
 *
 * Encoding is deliberately redundant — chip text, line style and caption — so it survives colour
 * blindness, greyscale printing and screenshots.
 */

export type Provenance = "measured" | "derived" | "forecast" | "missing";

export interface ProvenanceMeta {
  letter: string;
  label: string;
  /** Static Tailwind classes; kept literal so the compiler can see them. */
  chip: string;
  description: string;
}

export const PROVENANCE: Record<Provenance, ProvenanceMeta> = {
  measured: {
    letter: "M",
    label: "measured",
    chip: "border-ink/25 bg-surface text-ink",
    description: "Reported by the source agency, unmodified.",
  },
  derived: {
    letter: "D",
    label: "derived",
    chip: "border-brand/45 bg-brand-soft text-brand",
    description: "Computed by this project from measured inputs. Method version is shown.",
  },
  forecast: {
    letter: "F",
    label: "forecast",
    chip: "border-dashed border-model/60 bg-surface text-model",
    description: "Model output for a future time. Not an observation.",
  },
  missing: {
    letter: "–",
    label: "missing",
    chip: "border-dashed border-line-strong bg-surface-2 text-ink-3",
    description: "Not reported. Rendered as a gap, never interpolated.",
  },
};

export interface LineStyle {
  width: number;
  dash?: string;
  markers: boolean;
}

export const LINE_STYLE: Record<Exclude<Provenance, "missing">, LineStyle> = {
  measured: { width: 2.25, markers: false },
  derived: { width: 1.75, markers: true },
  forecast: { width: 2, dash: "4 4", markers: false },
};

export const sourceLabel = {
  level: "HHS",
  storage: "STR",
  inflow: "FIN",
  outflow: "FOL",
  rain: "MPS",
} as const;
