import { useMemo, useState } from "react";
import { BarChart3, CalendarClock, MessageSquare, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";
import { PanelCard } from "../PanelCard";
import { buttonVariants } from "@/components/ui/button";
import { useCollectionDominance } from "@/hooks/useCollectionDominance";
import { useCollectionQuestions } from "@/hooks/useCollectionQuestions";
import { useCompetitors } from "@/hooks/useCompetitors";
import { formatPercent } from "../monitoramento/results-model";
import { buildDominance, type DominanceEngine, type DominanceEntry, type DominanceSummary } from "./dominance-model";
import { dominanceCopy as copy } from "./dominance-copy";

function Row({ entry, total, fillClass, fillColor }: { entry: DominanceEntry; total: number; fillClass?: string; fillColor?: string }) {
  return <li data-testid="dominance-row" aria-label={copy.rowLabel(entry.name, entry.count, total)} className="flex items-center gap-3">
    <span className="flex w-28 min-w-0 shrink-0 items-center gap-1.5 sm:w-40">
      <span className={`truncate text-sm text-foreground${entry.brand ? " font-medium" : ""}`}>{entry.name}</span>
      {entry.brand && <span data-testid="dominance-you" className="shrink-0 rounded bg-primary/10 px-1.5 text-xs text-primary">{copy.you}</span>}
    </span>
    <span aria-hidden="true" className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
      <span className={`block h-full rounded-full${fillClass ? ` ${fillClass}` : ""}`} style={{ width: `${Math.round(entry.pct ?? 0)}%`, ...(fillColor ? { backgroundColor: fillColor } : {}) }} />
    </span>
    <span className="w-12 shrink-0 text-right text-sm font-medium text-foreground">{formatPercent(entry.pct)}</span>
  </li>;
}

function SummaryCard({ summary, brandName }: { summary: DominanceSummary; brandName: string }) {
  const circumference = 2 * Math.PI * 36;
  const arc = (summary.pct ?? 0) / 100 * circumference;
  const brand: DominanceEntry = { key: "brand", name: brandName, count: summary.brandCount, pct: summary.pct, registered: false, brand: true };
  return <PanelCard icon={BarChart3} title={copy.summaryTitle} testId="dominance-summary">
    <div className="grid grid-cols-1 items-center gap-5 sm:grid-cols-[auto_1fr]">
      <div className="flex flex-col items-center gap-2">
        <svg viewBox="0 0 90 90" className="h-28 w-28" role="img" aria-label={copy.ringLabel(brandName, summary.pct, summary.engines)}>
          <circle cx="45" cy="45" r="36" fill="none" strokeWidth="9" className="stroke-muted" />
          {arc > 0 && <circle data-testid="dominance-ring-arc" cx="45" cy="45" r="36" fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-primary" strokeDasharray={`${arc} ${circumference}`} transform="rotate(-90 45 45)" />}
          <text x="45" y="45" textAnchor="middle" dominantBaseline="central" fontSize="18" fontWeight="500" className="fill-foreground">{formatPercent(summary.pct)}</text>
        </svg>
        <p className="text-center text-xs text-foreground/70">{copy.ringCaption(brandName, summary.engines.length)}</p>
      </div>
      <div>
        <ul className="space-y-2.5">
          <Row entry={brand} total={summary.total} fillClass="bg-primary" />
          {summary.top.map(entry => <Row key={entry.key} entry={entry} total={summary.total} fillClass="bg-foreground/30" />)}
        </ul>
        <p className="mt-3 text-xs text-foreground/70">{copy.summaryTotal(summary.engines, summary.total)}</p>
      </div>
    </div>
  </PanelCard>;
}

function EngineCard({ engine, brandName }: { engine: DominanceEngine; brandName: string }) {
  const [open, setOpen] = useState(false);
  const rows = open ? engine.others : engine.visible;
  return <PanelCard icon={MessageSquare} title={engine.label} testId={`dominance-engine-${engine.id}`}
    actions={<span data-testid="dominance-chip" className="shrink-0 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">{copy.chip(engine.position)}</span>}>
    <p className="mb-4 text-sm text-foreground/70">{copy.sentence(engine.position, brandName, engine.brand.pct, engine.id)}</p>
    <ul className="space-y-2.5">
      <Row entry={engine.brand} total={engine.total} fillColor={engine.color} />
      {rows.map(entry => <Row key={entry.key} entry={entry} total={engine.total} fillClass="bg-foreground/30" />)}
    </ul>
    {engine.hiddenCount > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="mt-3 rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {open ? copy.showLess : copy.showAll(engine.others.length + 1)}
    </button>}
  </PanelCard>;
}

export function DominanceSection({ brandId, brandName }: { brandId?: string; brandName: string }) {
  const { status } = useCollectionQuestions(brandId);
  const dominance = useCollectionDominance(brandId);
  const competitors = useCompetitors(brandId);
  const names = useMemo(() => (competitors.data ?? []).map(item => item.nome), [competitors.data]);
  const model = useMemo(() => dominance.data ? buildDominance(dominance.data.rows, names, brandName) : null, [dominance.data, names, brandName]);
  if (status.data?.plan_allowed === false) return null;
  if (status.isError || dominance.isError || competitors.isError) return <p role="status" className="text-sm text-foreground/70">{copy.error}</p>;
  if (status.isLoading || dominance.isLoading || competitors.isLoading) return null;
  if (!dominance.data || !model) return <PanelCard icon={CalendarClock} title={copy.emptyTitle} testId="dominance-empty">
    <p className="text-sm text-foreground/70">{copy.emptyText}</p>
    <Link to="/dashboard/monitoramento" className={`${buttonVariants({ variant: "secondary", size: "sm" })} mt-4`}>{copy.monitor}</Link>
  </PanelCard>;
  const nextDate = status.data?.next_reading_not_before;
  const next = nextDate && new Date(nextDate).getTime() > Date.now() ? nextDate : undefined;
  const totals = model.engines.map(engine => engine.total);
  const grid = model.engines.length >= 3 ? "grid grid-cols-1 gap-4 xl:grid-cols-3" : "grid grid-cols-1 gap-4 lg:grid-cols-2";
  return <div className="space-y-6">
    {model.engines.length >= 2 && <SummaryCard summary={model.summary} brandName={brandName} />}
    {names.length === 0 && <PanelCard icon={UserPlus} title={copy.noCompetitorsTitle} tone="accent" testId="dominance-no-competitors">
      <p className="text-sm text-foreground/70">{copy.noCompetitorsText}</p>
      <Link to="/dashboard/configuracoes" className={`${buttonVariants({ variant: "secondary", size: "sm" })} mt-4`}>{copy.noCompetitorsButton}</Link>
    </PanelCard>}
    {model.pending > 0 && <p className="text-xs text-foreground/70">{copy.pending(model.pending)}</p>}
    <div data-testid="dominance-grid" className={grid}>
      {model.engines.map(engine => <EngineCard key={engine.id} engine={engine} brandName={brandName} />)}
    </div>
    {totals.length > 0 && <p data-testid="dominance-footer" className="text-xs text-foreground/70">{copy.footer(dominance.data.reading.started_at, next, Math.min(...totals), Math.max(...totals))}</p>}
  </div>;
}
