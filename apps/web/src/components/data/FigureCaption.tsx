import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

/** The required caption under every figure: what it is, how it was made, when it was made. */
export function FigureCaption({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <figcaption className={cn("mt-3 border-t border-line pt-2.5 text-[11.5px] leading-4 text-ink-3", className)}>
      {children}
    </figcaption>
  );
}

export function Sep() {
  return <span aria-hidden className="mx-1.5 text-line-strong">·</span>;
}
