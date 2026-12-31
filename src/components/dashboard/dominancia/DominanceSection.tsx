import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BarChart3, CalendarClock, Check, Lock, MessageSquare, Plus, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";
import { PanelCard } from "../PanelCard";
import { buttonVariants } from "@/components/ui/button";
import { useCollectionDominance } from "@/hooks/useCollectionDominance";
import { useCollectionQuestions } from "@/hooks/useCollectionQuestions";
import { useCompetitors } from "@/hooks/useCompetitors";
import { useCompetitorActions } from "@/hooks/useCompetitorActions";
import { useSubscriptionStatus } from "@/hooks/useSubscriptionStatus";
import { toast } from "@/hooks/use-toast";
import { competitorPlanFor, competitorLimitFor, competitorAtLimitMessage } from "@/lib/competitor-limit";
import { formatPercent } from "../monitoramento/results-model";
import { buildDominance, type Dominance, type DominanceEngine, type RankedDominanceEntry, type DominanceSummary } from "./dominance-model";
import { dominanceCopy as copy } from "./dominance-copy";
import { PositionBanner } from "./PositionBanner";
import { CompetitorsCard, type CompetitorCardNotice, type CompetitorMark, type MarkedCompetitor } from "./CompetitorsCard";

function Row({ entry, total, fillClass, fillColor, action, stacked = false }: { entry: RankedDominanceEntry; total: number; fillClass?: string; fillColor?: string; action?: ReactNode; stacked?: boolean }) {
  return <li data-testid="dominance-row" aria-label={copy.rowLabel(entry.name, entry.count, total, entry.rank)} className={`${stacked ? "grid grid-cols-[1.5rem_minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 sm:flex sm:gap-3 [&>[data-testid=dominance-row-action]]:col-start-3 [&>[data-testid=dominance-row-action]]:row-start-1 [&>[data-testid=dominance-row-action]]:justify-self-end sm:[&>[data-testid=dominance-row-action]]:col-auto sm:[&>[data-testid=dominance-row-action]]:row-auto sm:[&>[data-testid=dominance-row-action]]:justify-self-auto" : "flex items-center gap-3"} rounded-lg border px-2 py-1.5 ${entry.brand ? "border-primary/30 bg-primary/10" : "border-transparent"}`}>
    <span data-testid="dominance-rank" className={`w-6 shrink-0 text-xs ${stacked ? "col-start-1 row-start-1 sm:col-auto sm:row-auto " : ""}${entry.brand ? "text-primary" : "text-foreground/70"}`}>{entry.rank}º</span>
    <span className={stacked ? "flex min-w-0 shrink-0 items-center gap-1.5 col-start-2 row-start-1 sm:w-40 sm:col-auto sm:row-auto" : "flex w-28 min-w-0 shrink-0 items-center gap-1.5 sm:w-40"}>
      <span className={`truncate text-sm text-foreground${entry.brand ? " font-semibold" : ""}`}>{entry.name}</span>
      {entry.brand && <span data-testid="dominance-you" className="sr-only">{copy.you}</span>}
    </span>
    <span aria-hidden="true" className={`h-2 min-w-0 flex-1 overflow-hidden rounded-full ${stacked ? "col-start-2 row-start-2 sm:col-auto sm:row-auto " : ""}${entry.brand ? "bg-primary/20" : "bg-muted"}`}>
      <span className={`block h-full rounded-full${fillClass ? ` ${fillClass}` : ""}`} style={{ width: `${Math.round(entry.pct ?? 0)}%`, ...(fillColor ? { backgroundColor: fillColor } : {}) }} />
    </span>
    <span className={`w-12 shrink-0 text-right text-sm font-medium text-foreground${stacked ? " col-start-3 row-start-2 sm:col-auto sm:row-auto" : ""}`}>{formatPercent(entry.pct)}</span>
    {action}
  </li>;
}

function SummaryCard({ summary, brandName }: { summary: DominanceSummary; brandName: string }) {
  const circumference = 2 * Math.PI * 36;
  const arc = (summary.pct ?? 0) / 100 * circumference;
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
          {summary.visible.map(entry => <Row key={entry.key} entry={entry} total={summary.total} fillClass={entry.brand ? "bg-primary" : "bg-foreground/30"} />)}
        </ul>
        <p className="mt-3 text-xs text-foreground/70">{copy.summaryTotal(summary.engines, summary.total)}</p>
      </div>
    </div>
  </PanelCard>;
}

type CompetitorActionState = "brand" | "remove" | "add" | "locked";

function CompetitorActionButton({ state, name, pending, onClick }: { state: CompetitorActionState; name: string; pending: boolean; onClick?: () => void }) {
  if (state === "brand") return <span data-testid="dominance-row-action" data-state="brand" aria-hidden="true" className="h-7 w-7 shrink-0 rounded-full" />;
  const Icon = state === "remove" ? Check : state === "locked" ? Lock : Plus;
  const tone = state === "remove" ? "border border-success/30 bg-success/10 text-success hover:bg-success/20"
    : state === "locked" ? "border border-dashed border-border text-foreground/70 hover:bg-muted" : "border border-border text-foreground hover:bg-muted";
  return <button type="button" data-testid="dominance-row-action" data-state={state} aria-busy={pending}
    aria-label={state === "remove" ? copy.removeLabel(name) : state === "locked" ? copy.lockLabel : copy.addLabel(name)}
    title={state === "remove" ? copy.removeTitle : state === "locked" ? copy.lockTitle : copy.addTitle}
    onClick={onClick}
    className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring before:absolute before:-inset-2 before:content-[''] ${tone}`}>
    <Icon aria-hidden="true" className="h-4 w-4" />
  </button>;
}

function markIsValid(model: Dominance, key: string, mark: CompetitorMark) {
  const entry = model.summary.ranking.find(item => item.key === key);
  return !!entry && !entry.brand && (mark.intent === "add" ? !entry.registered : entry.registered);
}

function EngineCard({ engine, brandName, limit, effectiveCount, markCount, notice, renderAction, onReview }: { engine: DominanceEngine; brandName: string; limit: number | null; effectiveCount: number; markCount: number; notice: string | null; renderAction: (entry: RankedDominanceEntry) => ReactNode; onReview: () => void }) {
  const [open, setOpen] = useState(false);
  const rows = open ? engine.ranking : engine.visible;
  const locked = limit !== null && effectiveCount >= limit;
  const hasUnregistered = rows.some(entry => !entry.brand && !entry.registered);
  return <PanelCard icon={MessageSquare} title={engine.label} testId={`dominance-engine-${engine.id}`}>
    <PositionBanner position={engine.position} label={copy.chip(engine.position)} sentence={copy.sentence(engine.position, brandName, engine.brand.pct, engine.id)} />
    <ul className="space-y-2.5">
      {rows.map(entry => <Row key={entry.key} entry={entry} total={engine.total} fillColor={entry.brand ? engine.color : undefined} fillClass={entry.brand ? undefined : "bg-foreground/30"} action={renderAction(entry)} stacked />)}
    </ul>
    {notice && <div data-testid="dominance-notice" role="status" className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2 text-xs text-foreground">
      <span>{notice}</span>
    </div>}
    {markCount > 0 && <p data-testid="dominance-pending-hint" className="mt-3 text-xs text-foreground/70">
      {copy.competitorsPendingHint(markCount)} <button type="button" onClick={onReview} className="font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{copy.competitorsReview}</button>
    </p>}
    {hasUnregistered && <p data-testid="dominance-legend" className="mt-3 text-xs text-foreground/70">
      {locked ? <><Lock aria-hidden="true" className="inline h-3.5 w-3.5 align-text-bottom" /> {copy.legendLimit(limit!).start} <Check aria-hidden="true" className="inline h-3.5 w-3.5 align-text-bottom" /> {copy.legendLimit(limit!).end}</>
        : <>{copy.legendAdd.before} <Plus aria-hidden="true" className="inline h-3.5 w-3.5 align-text-bottom" /> {copy.legendAdd.after}</>}
    </p>}
    {engine.hiddenCount > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="mt-3 rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {open ? copy.showLess : copy.showAll(engine.hiddenCount)}
    </button>}
  </PanelCard>;
}

export function DominanceSection({ brandId, brandName }: { brandId?: string; brandName: string }) {
  const { status } = useCollectionQuestions(brandId);
  const dominance = useCollectionDominance(brandId);
  const competitors = useCompetitors(brandId);
  const { plano, planoPretendido, isTrial, isAdmin } = useSubscriptionStatus();
  const limitPlano = competitorPlanFor(plano, planoPretendido, isTrial);
  const limit = competitorLimitFor(limitPlano, isAdmin);
  const count = competitors.data?.length ?? 0;
  const actions = useCompetitorActions(brandId);
  const names = useMemo(() => (competitors.data ?? []).map(item => item.nome), [competitors.data]);
  const model = useMemo(() => dominance.data ? buildDominance(dominance.data.rows, names, brandName) : null, [dominance.data, names, brandName]);
  const [marks, setMarks] = useState<Record<string, CompetitorMark>>({});
  const [engineNotice, setEngineNotice] = useState<{ engineId: string; message: string } | null>(null);
  const [cardNotice, setCardNotice] = useState<CompetitorCardNotice | null>(null);
  const savingRef = useRef(false);
  const validMarks = useMemo<MarkedCompetitor[]>(() => model ? Object.entries(marks).map(([key, mark]) => ({ key, ...mark })).filter(mark => markIsValid(model, mark.key, mark)) : [], [marks, model]);
  const validMarkMap = useMemo(() => new Map(validMarks.map(mark => [mark.key, mark])), [validMarks]);
  const effectiveCount = count - validMarks.filter(mark => mark.intent === "remove").length + validMarks.filter(mark => mark.intent === "add").length;

  useEffect(() => {
    if (!model) return;
    setMarks(current => {
      const entries = Object.entries(current);
      const kept = entries.filter(([key, mark]) => markIsValid(model, key, mark));
      return kept.length === entries.length ? current : Object.fromEntries(kept);
    });
  }, [model]);

  useEffect(() => {
    if (validMarks.length === 0) return;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [validMarks.length]);

  if (status.data?.plan_allowed === false) return null;
  if (status.isError || dominance.isError || competitors.isError) return <p role="status" className="text-sm text-foreground/70">{copy.error}</p>;
  if (status.isLoading || dominance.isLoading || competitors.isLoading) return null;
  if (!dominance.data || !model) return <PanelCard icon={CalendarClock} title={copy.emptyTitle} testId="dominance-empty">
    <p className="text-sm text-foreground/70">{copy.emptyText}</p>
    <Link to="/dashboard/monitoramento" className={`${buttonVariants({ variant: "secondary", size: "sm" })} mt-4`}>{copy.monitor}</Link>
  </PanelCard>;

  const reviewCard = () => {
    setEngineNotice(null);
    document.querySelector<HTMLElement>('[data-testid="dominance-competitors"]')?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  const handleAction = (entry: RankedDominanceEntry, engineId?: string) => {
    if (actions.pending || savingRef.current) return;
    setCardNotice(null);
    setEngineNotice(null);
    const mark = validMarkMap.get(entry.key);
    const effectiveRegistered = mark ? mark.intent === "add" : entry.registered;
    const locked = !mark && !effectiveRegistered && limit !== null && effectiveCount >= limit;
    if (locked) {
      const message = competitorAtLimitMessage(limitPlano);
      if (engineId) setEngineNotice({ engineId, message });
      else setCardNotice({ kind: "limit", message });
      return;
    }
    setMarks(current => {
      const next = { ...current };
      if (next[entry.key]) delete next[entry.key];
      else next[entry.key] = { name: entry.name, intent: entry.registered ? "remove" : "add" };
      return next;
    });
  };
  const actionFor = (entry: RankedDominanceEntry, engineId?: string) => {
    if (entry.brand) return <CompetitorActionButton state="brand" name={entry.name} pending={actions.pending} />;
    const mark = validMarkMap.get(entry.key);
    const effectiveRegistered = mark ? mark.intent === "add" : entry.registered;
    const locked = !mark && !effectiveRegistered && limit !== null && effectiveCount >= limit;
    const state: CompetitorActionState = mark ? (effectiveRegistered ? "remove" : "add") : effectiveRegistered ? "remove" : locked ? "locked" : "add";
    return <CompetitorActionButton state={state} name={entry.name} pending={actions.pending} onClick={() => handleAction(entry, engineId)} />;
  };
  const confirmChanges = async () => {
    if (actions.pending || savingRef.current || validMarks.length === 0) return;
    savingRef.current = true;
    setEngineNotice(null);
    try {
      const result = await actions.apply({
        add: validMarks.filter(mark => mark.intent === "add").map(mark => mark.name),
        remove: validMarks.filter(mark => mark.intent === "remove").map(mark => mark.name),
      }, limit);
      if (result.kind === "limit") {
        setCardNotice({ kind: "limit", message: competitorAtLimitMessage(limitPlano) });
        return;
      }
      setMarks({});
      if (result.added.length + result.removed.length > 0) setCardNotice({ kind: "result", added: result.added, removed: result.removed, finalCount: result.finalCount });
      else setCardNotice(null);
    } catch {
      setMarks({});
      setCardNotice(null);
      setEngineNotice(null);
      toast({ title: copy.actionErrorTitle, description: copy.actionErrorText, variant: "destructive" });
    } finally {
      savingRef.current = false;
    }
  };
  const nextDate = status.data?.next_reading_not_before;
  const next = nextDate && new Date(nextDate).getTime() > Date.now() ? nextDate : undefined;
  const totals = model.engines.map(engine => engine.total);
  const grid = model.engines.length >= 3 ? "grid grid-cols-1 gap-4 xl:grid-cols-3" : "grid grid-cols-1 gap-4 lg:grid-cols-2";
  const showCompetitorsCard = model.summary.ranking.some(entry => entry.registered) || validMarks.length > 0;
  return <div className="space-y-6">
    {model.engines.length >= 2 && <SummaryCard summary={model.summary} brandName={brandName} />}
    {names.length === 0 && <PanelCard icon={UserPlus} title={copy.noCompetitorsTitle} tone="accent" testId="dominance-no-competitors">
      <p className="text-sm text-foreground/70">{copy.noCompetitorsText}</p>
      <Link to="/dashboard/configuracoes" className={`${buttonVariants({ variant: "secondary", size: "sm" })} mt-4`}>{copy.noCompetitorsButton}</Link>
    </PanelCard>}
    {model.pending > 0 && <p className="text-xs text-foreground/70">{copy.pending(model.pending)}</p>}
    <div data-testid="dominance-grid" className={grid}>
      {model.engines.map(engine => <EngineCard key={engine.id} engine={engine} brandName={brandName} limit={limit} effectiveCount={effectiveCount} markCount={validMarks.length} notice={engineNotice?.engineId === engine.id ? engineNotice.message : null} renderAction={entry => actionFor(entry, engine.id)} onReview={reviewCard} />)}
    </div>
    {showCompetitorsCard && <CompetitorsCard model={model} marks={validMarks} effectiveCount={effectiveCount} limit={limit} pending={actions.pending} notice={cardNotice} renderAction={entry => actionFor(entry)} onConfirm={() => void confirmChanges()} />}
    {totals.length > 0 && <p data-testid="dominance-footer" className="text-xs text-foreground/70">{copy.footer(dominance.data.reading.started_at, next, Math.min(...totals), Math.max(...totals))}</p>}
  </div>;
}
