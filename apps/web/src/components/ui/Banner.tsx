import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { cn } from "@/lib/cn";
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";

type Variant = "info" | "warn" | "danger" | "ok";

const MAP: Record<Variant, { alertVariant: "default" | "warn" | "destructive" | "ok"; icon: ReactNode }> = {
  info: { alertVariant: "default", icon: <Info className="size-4" aria-hidden /> },
  warn: { alertVariant: "warn", icon: <AlertTriangle className="size-4" aria-hidden /> },
  danger: { alertVariant: "destructive", icon: <ShieldAlert className="size-4" aria-hidden /> },
  ok: { alertVariant: "ok", icon: <CheckCircle2 className="size-4" aria-hidden /> },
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
  const cfg = MAP[variant];
  return (
    <Alert variant={cfg.alertVariant} className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      {cfg.icon}
      <div className="min-w-0 flex-1">
        {title ? <AlertTitle>{title}</AlertTitle> : null}
        {children ? <AlertDescription>{children}</AlertDescription> : null}
      </div>
      {actions ? <div className="shrink-0 pl-0!">{actions}</div> : null}
    </Alert>
  );
}
