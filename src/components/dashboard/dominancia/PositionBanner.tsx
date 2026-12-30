import { CircleOff, Equal, Scale, TrendingDown, Trophy, type LucideIcon } from "lucide-react";
import type { DominancePosition, PositionKind } from "./dominance-model";

const POSITION_STYLE: Record<PositionKind, { tone: string; icon: LucideIcon }> = {
  lead: { tone: "bg-success/10 text-success", icon: Trophy },
  tied: { tone: "bg-primary/10 text-primary", icon: Equal },
  "close-lead": { tone: "bg-primary/10 text-primary", icon: Scale },
  "close-behind": { tone: "bg-accent/10 text-accent", icon: Scale },
  behind: { tone: "bg-muted text-foreground/70", icon: TrendingDown },
  absent: { tone: "bg-muted text-foreground/70", icon: CircleOff },
};

export function PositionBanner({ position, label }: { position: DominancePosition; label: string }) {
  const { tone, icon: Icon } = POSITION_STYLE[position.kind];
  return <div data-testid="dominance-chip" data-kind={position.kind} className={`mb-4 flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium ${tone}`}>
    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
    <span>{label}</span>
  </div>;
}