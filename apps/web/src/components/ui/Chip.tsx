import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

type Tone = "neutral" | "brand" | "warn" | "danger" | "ok";

const TONES: Record<Tone, string> = {
  neutral: "border-line-strong/70 text-ink-2",
  brand: "border-brand/35 bg-brand-soft/60 text-brand",
  warn: "border-warn/40 bg-warn/10 text-ink",
  danger: "border-danger/40 bg-danger/10 text-danger",
  ok: "border-ok/40 bg-ok/10 text-ink",
};

export function Chip({
  children,
  tone = "neutral",
  className,
  title,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-[2px] text-[11px] leading-4 font-medium tracking-wide whitespace-nowrap",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
