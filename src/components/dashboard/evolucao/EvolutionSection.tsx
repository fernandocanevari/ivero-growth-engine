import { CalendarClock, MessageCircleQuestion, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import { PanelCard } from "../PanelCard";
import { InfoTooltip } from "@/components/InfoTooltip";
import { buttonVariants } from "@/components/ui/button";
import { useCollectionEvolution } from "@/hooks/useCollectionEvolution";
import { useCollectionQuestions } from "@/hooks/useCollectionQuestions";
import { ENGINES, formatPercent, formatPosition } from "../monitoramento/results-model";
import { questionDate } from "../monitoramento/questions-copy";
import { changePoints, comparable, direction, type EvolutionPoint } from "./evolution-model";
import { evolutionCopy as copy } from "./evolution-copy";

function Change({ value, pill = false }: { value: number | null; pill?: boolean }) {
  const trend = direction(value);
  if (trend === "same") return <Minus aria-hidden="true" className="h-4 w-4 text-foreground/70" />;
  const Icon = trend === "up" ? TrendingUp : TrendingDown;
  return <span data-testid={pill ? "evolution-change" : "question-change"} className={`inline-flex items-center justify-end gap-1 text-sm font-medium ${trend === "up" ? "text-success" : "text-destructive"} ${pill ? `rounded-full px-2 py-1 ${trend === "up" ? "bg-success/10" : "bg-destructive/10"}` : ""}`}>
    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />{copy.change(value!)}
  </span>;
}

function Timeline({ point, next }: { point: EvolutionPoint; next?: string }) {
  return <svg viewBox="0 0 640 125" className="w-full" role="img" aria-label={copy.timelineLabel(point.date, next)}>
    {next && <line x1="160" y1="30" x2="480" y2="30" stroke="hsl(var(--border))" strokeWidth="2" strokeDasharray="5 5" />}
    <circle cx="160" cy="30" r="8" fill="hsl(var(--primary))" />
    <text x="160" y="65" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="14">{questionDate(point.date)}</text>
    <text x="160" y="90" textAnchor="middle" fill="hsl(var(--foreground) / .7)" fontSize="12">{copy.first}</text>
    {next && <><circle cx="480" cy="30" r="8" fill="none" stroke="hsl(var(--accent))" strokeWidth="2" strokeDasharray="3 3" />
      <text x="480" y="65" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="14">{copy.nextDate(next)}</text>
      <text x="480" y="90" textAnchor="middle" fill="hsl(var(--foreground) / .7)" fontSize="12">{copy.next}</text></>}
  </svg>;
}

function EvolutionChart({ points }: { points: EvolutionPoint[] }) {
  const shown = points.slice(-12);
  const engines = ENGINES.filter(engine => shown.some(point => point.engines.some(item => item.id === engine.id)));
  const x = (index: number) => 48 + index * (560 / Math.max(1, shown.length - 1));
  const y = (pct: number) => 150 - pct * 1.2;
  return <>
    <svg viewBox="0 0 640 190" className="mt-5 w-full" role="img" aria-label={copy.chartLabel(shown[0].overall.pct, shown[shown.length - 1].overall.pct)}>
      {[0, 50, 100].map(pct => <g key={pct}><line x1="48" x2="608" y1={y(pct)} y2={y(pct)} stroke="hsl(var(--border))" />
        <text x="38" y={y(pct) + 4} textAnchor="end" fill="hsl(var(--foreground) / .7)" fontSize="11">{formatPercent(pct)}</text></g>)}
      {shown.map((point, index) => <g key={point.id}>
        {(shown.length <= 8 || index % 2 === 0 || index === shown.length - 1) && <text x={x(index)} y="175" textAnchor="middle" fill="hsl(var(--foreground) / .7)" fontSize="11">{questionDate(point.date)}</text>}
        {index > 0 && !comparable(shown[index - 1], point) && <g><line x1={(x(index - 1) + x(index)) / 2} x2={(x(index - 1) + x(index)) / 2} y1="26" y2="150" stroke="hsl(var(--accent))" strokeDasharray="4 4" />
          <text x={(x(index - 1) + x(index)) / 2} y="15" textAnchor="middle" fill="hsl(var(--foreground) / .7)" fontSize="10">{copy.newQuestions}</text></g>}
      </g>)}
      {engines.map((engine, engineIndex) => <g key={engine.id}>
        {shown.slice(1).map((point, index) => {
          const before = shown[index].engines.find(item => item.id === engine.id)?.pct;
          const after = point.engines.find(item => item.id === engine.id)?.pct;
          return before != null && after != null ? <line key={point.id} x1={x(index)} y1={y(before)} x2={x(index + 1)} y2={y(after)} stroke={engine.color} strokeWidth="2" /> : null;
        })}
        {shown.map((point, index) => {
          const pct = point.engines.find(item => item.id === engine.id)?.pct;
          return pct != null ? <g key={point.id}><circle data-testid="evolution-point" data-engine={engine.id} cx={x(index)} cy={y(pct)} r="4" fill={engine.color} />
            <text x={x(index)} y={y(pct) + (engineIndex === 1 ? 17 : -9)} textAnchor="middle" fill={engine.color} fontSize="10">{formatPercent(pct)}</text></g> : null;
        })}
      </g>)}
    </svg>
    <div className="mt-2 flex flex-wrap justify-center gap-4 text-xs">{engines.map(engine => <span key={engine.id} className="inline-flex items-center gap-1.5 text-foreground/70"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: engine.color }} />{engine.label}</span>)}</div>
  </>;
}

export function EvolutionSection({ brandId, brandName }: { brandId?: string; brandName: string }) {
  const { status } = useCollectionQuestions(brandId);
  const evolution = useCollectionEvolution(brandId);
  if (status.data?.plan_allowed === false) return null;
  if (status.isError || evolution.isError) return <p role="status" className="text-sm text-foreground/70">{copy.error}</p>;
  if (status.isLoading || evolution.isLoading) return null;
  const points = evolution.data;
  if (!points?.length) return <PanelCard icon={CalendarClock} title={copy.emptyTitle} testId="evolution-empty">
    <p className="text-sm text-foreground/70">{copy.emptyText}</p>
    <Link to="/dashboard/monitoramento" className={`${buttonVariants({ variant: "secondary", size: "sm" })} mt-4`}>{copy.monitor}</Link>
  </PanelCard>;
  const latest = points[points.length - 1];
  if (points.length === 1) {
    const nextDate = status.data?.next_reading_not_before;
    const next = nextDate && new Date(nextDate).getTime() > Date.now() ? nextDate : undefined;
    const tileCount = latest.engines.length + 2;
    const tileClasses = tileCount === 3 ? "grid grid-cols-2 gap-3 sm:grid-cols-3"
      : tileCount === 5 ? "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
      : "grid grid-cols-2 gap-3 lg:grid-cols-4";
    return <div className="space-y-6">
      <PanelCard icon={CalendarClock} title={copy.timeline} subtitle={copy.timelineSubtitle} testId="evolution-timeline">
        <Timeline point={latest} next={next} />
        <h3 className="mb-3 text-sm font-medium text-foreground/70">{copy.baseline}</h3>
        <div data-testid="evolution-tiles" className={tileClasses}>
          {[{ label: copy.all, value: formatPercent(latest.overall.pct), color: undefined }, ...latest.engines.map(engine => ({ label: engine.label, value: formatPercent(engine.pct), color: engine.color })), { label: copy.position, value: formatPosition(latest.overall.avgPosition), color: undefined }].map(tile =>
            <div key={tile.label} className="rounded-lg border border-border bg-muted p-3"><p className="text-xs text-foreground/70">{tile.label}</p><p className="mt-1 text-xl font-semibold text-foreground" style={{ color: tile.color }}>{tile.value}</p></div>)}
        </div>
      </PanelCard>
      <PanelCard icon={TrendingUp} title={<span className="text-xl">{copy.now}</span>} tone="accent"><p className="text-sm text-foreground/70">{copy.nowText}</p></PanelCard>
    </div>;
  }
  const previous = points[points.length - 2];
  const canCompare = comparable(previous, latest);
  const change = changePoints(previous.overall.pct, latest.overall.pct);
  return <div className="space-y-6">
    <PanelCard icon={TrendingUp} title={copy.changed} testId="evolution-summary" subtitle={<>
      <span>{copy.comparison(brandName, previous.date, latest.date, previous.overall.pct, latest.overall.pct)}</span>{canCompare && <span className="ml-2 inline-flex items-center align-middle"><Change value={change} pill />{change !== null && change !== 0 && <InfoTooltip text={copy.changeTip(previous.overall.pct!, latest.overall.pct!)} />}</span>}
    </>}>
      {canCompare && previous.overall.avgPosition !== null && latest.overall.avgPosition !== null && <p className="text-xs text-foreground/70">{copy.positionComparison(previous.overall.avgPosition, latest.overall.avgPosition)}</p>}
      {latest.overall.pending > 0 && <p className="mt-2 text-xs text-foreground/70">{copy.pending(latest.overall.pending)}</p>}
      <EvolutionChart points={points} />
    </PanelCard>
    {canCompare ? <PanelCard icon={MessageCircleQuestion} title={copy.questions} subtitle={copy.questionsSubtitle(previous.date, latest.date)} testId="evolution-questions">
      <div className="divide-y divide-border">{latest.questions.map((question, index) => <div key={question.id} data-testid="evolution-question" className="flex items-center gap-2 py-3 sm:gap-3">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">{index + 1}</span>
        <span className="min-w-0 flex-1 text-sm text-foreground">{question.texto}</span>
        <span className="w-14 shrink-0 text-right text-sm font-medium text-foreground">{formatPercent(question.pct)}</span>
        <span className="flex w-20 shrink-0 justify-end"><Change value={changePoints(previous.questions.find(item => item.id === question.id)?.pct ?? null, question.pct)} /></span>
      </div>)}</div>
    </PanelCard> : <PanelCard icon={MessageCircleQuestion} title={copy.different} tone="accent" testId="evolution-not-comparable"><p className="text-sm text-foreground/70">{copy.differentText}</p></PanelCard>}
  </div>;
}