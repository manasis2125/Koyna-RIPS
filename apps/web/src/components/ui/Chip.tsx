import { Badge } from "@/components/ui/badge";
import type { ReactNode } from "react";

type Tone = "neutral" | "brand" | "warn" | "danger" | "ok";

const TONE_MAP = {
  neutral: "outline",
  brand: "derived",
  warn: "warn",
  danger: "destructive",
  ok: "ok",
} as const;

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
    <Badge variant={TONE_MAP[tone]} title={title} className={className}>
      {children}
    </Badge>
  );
}
