import type { ReactNode } from "react";
import { Users } from "lucide-react";
import { PanelCard } from "../PanelCard";
import { buttonVariants } from "@/components/ui/button";
import { formatPercent } from "../monitoramento/results-model";
import type { Dominance, DominanceEngine, RankedDominanceEntry } from "./dominance-model";
import { dominanceCopy as copy } from "./dominance-copy";

export type CompetitorMark = { name: string; intent: "add" | "remove" };
export type MarkedCompetitor = CompetitorMark & { key: string };
export type CompetitorCardNotice = { kind: "limit"; message: string };

type Props = {
  model: Dominance;
  marks: MarkedCompetitor[];
  effectiveCount: number;
  limit: number | null;
  pending: boolean;
  notice: CompetitorCardNotice | null;
  renderAction: (entry: RankedDominanceEntry) => ReactNode;
  onConfirm: () => void;
};

function EngineCell({ engine, entry }: { engine: DominanceEngine; entry: RankedDominanceEntry }) {
  const ranked = engine.ranking.find(item => item.key === entry.key);
  return <span data-testid="dominance-competitor-cell" data-engine={engine.id} className="min-w-0 sm:flex-1">
    <span className="text-foreground/70">{engine.label}{ranked ? " " : ": "}</span>
    <span className="text-foreground">{ranked ? copy.competitorsCellRank(ranked.rank, ranked.pct) : copy.competitorsCellAbsent}</span>
  </span>;
}

function CompetitorRow({ entry, mark, model, renderAction }: { entry: RankedDominanceEntry; mark?: MarkedCompetitor; model: Dominance; renderAction: Props["renderAction"] }) {
  const status = mark?.intent === "remove" ? "remove" : mark?.intent === "add" ? "add" : "kept";
  const tagClass = status === "remove" ? "border border-destructive/50 text-destructive" : status === "add" ? "border border-success/50 text-success" : "border border-transparent text-foreground/70";
  return <li data-testid="dominance-competitor-row" className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-lg border border-transparent px-2 py-1.5 sm:flex sm:gap-3 [&>[data-testid=dominance-row-action]]:col-start-1 [&>[data-testid=dominance-row-action]]:row-start-1 sm:[&>[data-testid=dominance-row-action]]:col-auto sm:[&>[data-testid=dominance-row-action]]:row-auto">
    {renderAction(entry)}
    <span className="col-start-2 row-start-1 min-w-0 sm:col-auto sm:row-auto sm:w-40">
      <span className={`block truncate text-sm ${status === "remove" ? "line-through text-foreground/70" : "text-foreground"}`}>{entry.name}</span>
    </span>
    <div className="col-start-2 col-end-4 row-start-2 flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-xs sm:col-auto sm:col-end-auto sm:row-auto sm:flex-1 sm:flex-nowrap">
      {model.engines.map(engine => <EngineCell key={engine.id} engine={engine} entry={entry} />)}
    </div>
    <span data-testid="dominance-competitor-tag" className={`col-start-3 row-start-1 justify-self-end rounded-full px-2 py-0.5 text-xs sm:col-auto sm:row-auto sm:w-24 sm:justify-self-auto text-center ${tagClass}`}>{copy.competitorsTags[status]}</span>
  </li>;
}

export function CompetitorsCard({ model, marks, effectiveCount, limit, pending, notice, renderAction, onConfirm }: Props) {
  const registered = model.summary.ranking.filter(entry => entry.registered);
  const additions = marks.filter(mark => mark.intent === "add").map(mark => model.summary.ranking.find(entry => entry.key === mark.key)).filter((entry): entry is RankedDominanceEntry => !!entry && !entry.registered);
  const rows = [...registered, ...additions];
  if (rows.length === 0) return null;
  const markByKey = new Map(marks.map(mark => [mark.key, mark]));
  const lines = notice ? [notice.message] : [];
  return <PanelCard icon={Users} title={copy.competitorsTitle} testId="dominance-competitors">
    <p data-testid="dominance-competitors-count" className="mb-3 text-sm text-foreground">{copy.competitorsCount(effectiveCount, limit)}</p>
    <ul className="space-y-2.5">
      {rows.map(entry => <CompetitorRow key={entry.key} entry={entry} mark={markByKey.get(entry.key)} model={model} renderAction={renderAction} />)}
    </ul>
    {lines.length > 0 && <div data-testid="dominance-competitors-notice" role="status" className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs text-foreground">
      {lines.map((line, index) => <p key={`${index}-${line}`}>{line}</p>)}
    </div>}
    {marks.length > 0 && <button type="button" data-testid="dominance-confirm" aria-busy={pending} onClick={onConfirm} className={`${buttonVariants({ variant: "default" })} mt-3`}>
      {pending ? copy.competitorsSaving : copy.competitorsConfirm(marks.length)}
    </button>}
  </PanelCard>;
}
