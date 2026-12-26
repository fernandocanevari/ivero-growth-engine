import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type PanelTone = "primary" | "accent";

type PanelCardProps = {
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  tone?: PanelTone;
  testId?: string;
  children: ReactNode;
};

export function PanelCard({ icon: Icon, title, subtitle, actions, tone = "primary", testId, children }: PanelCardProps) {
  return <Card className={cn("overflow-hidden border-t-4 p-6", tone === "primary" ? "border-t-primary" : "border-t-accent")} data-testid={testId}>
    <div className="mb-4 flex items-start justify-between gap-4">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={cn("flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg", tone === "primary" ? "bg-primary/10" : "bg-accent/10")}>
          <Icon className={cn("h-4 w-4", tone === "primary" ? "text-primary" : "text-accent")} />
        </span>
        <div>
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          {subtitle && <div className="mt-0.5 max-w-2xl text-xs text-foreground/70">{subtitle}</div>}
        </div>
      </div>
      {actions}
    </div>
    <div aria-hidden="true" className={cn("mb-4 h-0.5 w-full rounded-full", tone === "primary" ? "bg-primary/20" : "bg-accent/20")} />
    {children}
  </Card>;
}

type PanelBlockProps = React.HTMLAttributes<HTMLDivElement> & { tone?: PanelTone };

export function PanelBlock({ tone = "primary", className, ...props }: PanelBlockProps) {
  return <div className={cn("rounded-lg border p-4", tone === "primary" ? "border-primary/20 bg-primary/5" : "border-accent/20 bg-accent/5", className)} {...props} />;
}
