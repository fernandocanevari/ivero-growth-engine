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

export function PositionBanner({ position, label, sentence }: { position: DominancePosition; label: string; sentence?: string }) {
  const { tone, icon: Icon } = POSITION_STYLE[position.kind];
  return <div data-testid="dominance-chip" data-kind={position.kind} className={`mb-4 flex ${sentence !== undefined ? "items-start" : "items-center"} gap-2 rounded-lg px-3 py-2.5 text-sm font-medium ${tone}`}>
    <Icon aria-hidden="true" className={`h-4 w-4 shrink-0${sentence !== undefined ? " mt-0.5" : ""}`} />
    {sentence !== undefined ? <div>
      <span>{label}</span>
      <span data-testid="dominance-sentence" className="block text-xs font-normal text-foreground/70">{sentence}</span>
    </div> : <span>{label}</span>}
  </div>;
}