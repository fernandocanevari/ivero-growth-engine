import { useState } from "react";
import { Radar, MessageCircleQuestion, CalendarClock, Trophy, ChevronDown } from "lucide-react";
import { PanelCard } from "@/components/dashboard/PanelCard";
import { InfoTooltip } from "@/components/InfoTooltip";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useCollectionResults } from "@/hooks/useCollectionResults";
import { useCollectionQuestions } from "@/hooks/useCollectionQuestions";
import { questionCopy, questionDate } from "./questions-copy";
import { resultsCopy as copy } from "./results-copy";
import { ENGINES, group, headline, tip, chip, defaultOpenQuestion, formatPercent, formatPosition, orderAnswers, paintStrip, type ResultRow } from "./results-model";

function Squares({ rows, color }: { rows: ResultRow[]; color: string }) {
  return <span aria-hidden="true" className="flex flex-wrap gap-1">{rows.map((row, i) => <span key={`${row.question_id}-${row.repetition}-${i}`} data-testid="answer-square"
    data-cited={String(row.cited)} className={`h-[14px] w-[14px] shrink-0 rounded-[2px] border ${row.cited === null ? "border-dashed" : ""}`}
    style={{ borderColor: color, backgroundColor: row.cited === true ? color : "transparent" }} />)}</span>;
}
export function ResultsSection({ brandId, brandName }: { brandId: string; brandName: string }) {
  const results = useCollectionResults(brandId);
  const { status } = useCollectionQuestions(brandId);
  const [selected, setSelected] = useState("all");
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  if (status.data?.plan_allowed === false || results.isLoading || status.isLoading) return null;
  if (results.isError) return <p className="text-xs text-muted-foreground" role="status">{copy.error}</p>;
  if (!results.data) return null;
  const { latest, rows, questions, hasPrevious } = results.data;
  const engines = ENGINES.filter(engine => rows.some(row => row.engine === engine.id));
  const selection = engines.length === 1 ? engines[0].id : engines.some(e => e.id === selected) ? selected : "all";
  const scopeEngines = engines.filter(engine => selection === "all" || engine.id === selection);
  const scope = rows.filter(row => selection === "all" || row.engine === selection);
  const stats = group(scope);
  const questionStats = questions.map(q => group(scope.filter(row => row.question_id === q.id)));
  const maxSquares = Math.max(0, ...questions.map(q => scope.filter(row => row.question_id === q.id && scopeEngines.some(engine => engine.id === row.engine)).length));
  const stripWidth = maxSquares ? maxSquares * 14 + (maxSquares - 1) * 4 : 0;
  const defaultIndex = defaultOpenQuestion(questionStats);
  const openId = open === undefined ? (defaultIndex === null ? null : questions[defaultIndex]?.id) : open;
  const date = questionDate(latest.finished_at ?? latest.started_at);
  const next = status.data?.next_reading_not_before;
  const future = next && new Date(next).getTime() > Date.now();
  const percentage = formatPercent(stats.pct), color = scopeEngines.length === 1 ? scopeEngines[0].color : ENGINES[0].color;
  return <section className="space-y-4" data-testid="collection-results">
    <div className="flex flex-wrap items-center justify-between gap-3">
      {engines.length > 1 ? <ToggleGroup type="single" value={selection} onValueChange={value => { if (value) { setSelected(value); setOpen(undefined); } }} aria-label={copy.selector} size="sm" variant="outline" className="flex-wrap justify-start">
        <ToggleGroupItem value="all" className="text-foreground data-[state=on]:text-foreground data-[state=on]:bg-accent/10">{copy.all}</ToggleGroupItem>
        {engines.map(engine => <ToggleGroupItem key={engine.id} value={engine.id} className="text-foreground data-[state=on]:text-foreground data-[state=on]:bg-accent/10">{engine.label}</ToggleGroupItem>)}
      </ToggleGroup> : <span />}
      <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs text-foreground">{copy.date(date)}</span>
    </div>
    <PanelCard icon={Radar} title={<>{copy.title}<InfoTooltip text={copy.tooltip(new Set(rows.map(row => row.question_id)).size, Math.max(0, ...rows.map(row => row.repetition)), engines.length, rows.length)} /></>} subtitle={copy.subtitle} testId="results-summary">
      <div className="flex flex-wrap items-center gap-6">
        <div className="relative h-28 w-28 shrink-0">
          <svg width="112" height="112" viewBox="0 0 112 112" role="img" aria-label={copy.donut(percentage)}>
            <circle cx="56" cy="56" r="46" fill="none" stroke="hsl(var(--muted))" strokeWidth="13" />
            <circle cx="56" cy="56" r="46" fill="none" stroke={color} strokeWidth="13" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - (stats.pct ?? 0)} transform="rotate(-90 56 56)" className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none" />
          </svg>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><strong className="font-display text-2xl text-foreground">{percentage}</strong><span className="text-[10px] text-muted-foreground">{copy.responses}</span></div>
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-sm leading-relaxed text-foreground">{headline(rows, brandName, selection)}</p>
          {scopeEngines.map(engine => { const items = orderAnswers(scope.filter(row => row.engine === engine.id)), counts = group(items); return <div key={engine.id} className="flex flex-wrap items-center gap-2 text-xs text-foreground">
            <span className="w-20">{engine.label}</span><Squares rows={items} color={engine.color} /><span>{copy.count(counts.cited, counts.total)}</span>
          </div>; })}
          {stats.pending > 0 && <p className="text-xs text-muted-foreground">{copy.pending(stats.pending)}</p>}
          {latest.status === "partial" && <p className="text-xs text-muted-foreground">{questionCopy.partial}</p>}
        </div>
        <div className="border-l border-border pl-6 text-foreground">
          <p className="text-xs">{copy.position}<InfoTooltip text={copy.positionTooltip} /></p>
          <div className="my-2 flex items-center gap-2"><Trophy aria-hidden="true" className="h-5 w-5 text-muted-foreground" /><strong data-testid="average-position" className="font-display text-3xl">{formatPosition(stats.avgPosition)}</strong></div>
          <p className="text-xs text-muted-foreground">{copy.positionCaption}</p>
        </div>
      </div>
    </PanelCard>
    <PanelCard icon={MessageCircleQuestion} title={copy.questions} subtitle={copy.questionsSubtitle} testId="results-questions" actions={selection === "all" && engines.length >= 2 ? <div className="flex flex-wrap gap-3 text-xs text-foreground">{engines.map(engine => <span key={engine.id} className="flex items-center gap-1"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: engine.color }} />{engine.label}</span>)}</div> : undefined}>
      <div className="divide-y divide-border">{questions.map((question, i) => {
        const items = rows.filter(row => row.question_id === question.id), counts = questionStats[i], label = chip(counts.pct, counts.resolved), detail = tip(items, selection);
        return <div key={question.id}>
          <button type="button" className="flex w-full flex-wrap items-center gap-3 rounded-lg py-4 text-left text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-expanded={openId === question.id} aria-controls={`result-${question.id}`} onClick={() => setOpen(openId === question.id ? null : question.id)}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs text-primary">{i + 1}</span>
            <span className="min-w-0 flex-1 text-sm font-medium">{question.texto}</span>
            <span className="flex w-full flex-wrap items-center gap-3 pl-10 sm:w-auto sm:flex-nowrap sm:pl-0">
              {(() => { const strip = scopeEngines.map(engine => { const answers = orderAnswers(items.filter(row => row.engine === engine.id)); return { engine, answers, g: group(answers) }; }); return <span className="flex max-w-full shrink-0 items-center">
                <span aria-hidden="true" data-testid="answer-strip" className="flex max-w-full flex-wrap justify-start gap-1" style={{ width: stripWidth }}>{paintStrip(items, scopeEngines.map(engine => engine.id)).map((square, k) => { const color = ENGINES.find(engine => engine.id === square.engine)?.color; return <span key={k} data-testid="answer-square"
                  data-cited={String(square.cited)} data-engine={square.engine ?? undefined} className={`h-[14px] w-[14px] shrink-0 rounded-[2px] border ${square.cited === true ? "" : "border-muted-foreground/50"} ${square.cited === null ? "border-dashed" : ""}`}
                  style={{ borderColor: color, backgroundColor: square.cited === true ? color : "transparent" }} />; })}</span>
                {strip.map(({ engine, g }) => <span key={engine.id} className="sr-only">{copy.srCount(engine.label, g.cited, g.total)}</span>)}
              </span>; })()}
              <span data-testid="label-slot" className="flex h-6 w-24 shrink-0 items-center justify-center">{label && <span className={`w-full rounded-full px-2 py-1 text-center text-[10px] ${label === copy.strong ? "bg-primary/10 text-primary" : label === copy.growing ? "border border-border bg-muted text-foreground" : "border border-accent bg-accent/10 text-foreground"}`}>{label}</span>}</span>
              <strong data-testid="percent-slot" className="w-14 shrink-0 text-right font-display text-lg">{formatPercent(counts.pct)}</strong><span className="flex w-4 shrink-0 items-center"><ChevronDown aria-hidden="true" className={`h-4 w-4 text-muted-foreground ${openId === question.id ? "rotate-180" : ""}`} /></span>
            </span>
          </button>
          {openId === question.id && <div id={`result-${question.id}`} className="pb-4 pl-10 text-sm text-foreground"><p>{detail.text}</p><p className="mt-1 text-xs text-muted-foreground">{detail.muted}</p></div>}
        </div>;
      })}</div>
    </PanelCard>
    <PanelCard icon={CalendarClock} tone="accent" title={copy.trend} subtitle={hasPrevious ? copy.previous : copy.first} testId="results-trend">
      {!hasPrevious && <div className="mb-4 flex flex-wrap items-center gap-3 text-xs text-foreground"><span className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-accent" />{copy.done(date)}</span>{future && <><span aria-hidden="true" className="w-12 border-t border-dashed border-border" /><span className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border border-accent" />{copy.next(questionDate(next))}</span></>}</div>}
      <p className="text-sm text-foreground">{hasPrevious ? copy.trendPrevious : copy.trendFirst}</p>
    </PanelCard>
  </section>;
}
