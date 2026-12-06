import { cn } from "@/lib/cn";
import { AlertTriangle, Info, ShieldAlert, CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";

type Variant = "info" | "warn" | "danger" | "ok";

const STYLES: Record<Variant, { box: string; icon: ReactNode }> = {
  info: { box: "border-line-strong/60 bg-surface-2 text-ink-2", icon: <Info className="size-4 shrink-0" aria-hidden /> },
  warn: { box: "border-warn/45 bg-warn/8 text-ink", icon: <AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden /> },
  danger: { box: "border-danger/45 bg-danger/8 text-ink", icon: <ShieldAlert className="size-4 shrink-0 text-danger" aria-hidden /> },
  ok: { box: "border-ok/40 bg-ok/8 text-ink", icon: <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden /> },
};

export function Banner({
  variant = "info",
  title,
  children,
  className,
  actions,
}: {
  variant?: Variant;
  title?: string;
  children?: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  const style = STYLES[variant];
  return (
    <div role={variant === "danger" ? "alert" : "status"} className={cn("flex gap-3 rounded-[6px] border px-3.5 py-3 text-[13px] leading-5", style.box, className)}>
      <span className="mt-[2px]">{style.icon}</span>
      <div className="min-w-0 flex-1">
        {title ? <div className="font-medium text-ink">{title}</div> : null}
        {children ? <div className="text-ink-2">{children}</div> : null}
      </div>
      {actions ? <div className="shrink-0 self-center">{actions}</div> : null}
    </div>
  );
}
