import { resultsCopy as copy } from "./results-copy";
export type ResultRow = { question_id: string; engine: string; repetition: number; cited: boolean | null; brand_position: number | null };
export const ENGINES = [
  { id: "chatgpt", label: "ChatGPT", color: "hsl(var(--primary))" },
  { id: "google_ai", label: "Google IA", color: "hsl(var(--accent))" },
  { id: "claude", label: "Claude", color: "hsl(var(--chart-3))" },
] as const;
export const knownRows = (rows: ResultRow[]) => rows.filter(row => ENGINES.some(engine => engine.id === row.engine));
export function group(input: ResultRow[]) {
  const rows = knownRows(input), resolved = rows.filter(row => row.cited !== null).length;
  const cited = rows.filter(row => row.cited === true).length;
  const positions = rows.filter(row => row.cited === true && row.brand_position !== null).map(row => row.brand_position!);
  return { total: rows.length, resolved, cited, pending: rows.length - resolved, pct: resolved ? Math.round(cited / resolved * 100) : null,
    avgPosition: positions.length ? positions.reduce((a, b) => a + b, 0) / positions.length : null };
}
export const formatPosition = (value: number | null) => value === null ? "—" : value.toFixed(1).replace(".", ",");
export const formatPercent = (value: number | null) => value === null ? "—" : `${Math.round(value)}%`;
function ranked(rows: ResultRow[]) {
  return ENGINES.map(engine => ({ ...engine, ...group(rows.filter(row => row.engine === engine.id)) }))
    .filter(engine => engine.pct !== null).sort((a, b) => b.pct! - a.pct!);
}
export function headline(rows: ResultRow[], brand: string, selected = "all") {
  const scope = selected === "all" ? rows : rows.filter(row => row.engine === selected);
  const { pct } = group(scope), engine = ENGINES.find(e => e.id === selected)?.label;
  if (pct === null) return copy.checking;
  if (pct === 0) return copy.zeroHeadline(brand, engine);
  if (engine) return copy.oneHeadline(brand, engine, pct);
  const ranks = ranked(scope), best = ranks[0], worst = ranks[ranks.length - 1];
  return copy.allHeadline(brand, pct) + (ranks.length >= 2 && best.pct! - worst.pct! >= 15 ? copy.divergence(best.label, worst.label) : "");
}
export function tip(rows: ResultRow[], selected = "all") {
  const scope = selected === "all" ? rows : rows.filter(row => row.engine === selected);
  const stats = group(scope), ranks = ranked(scope), best = ranks[0], worst = ranks[ranks.length - 1];
  let text = stats.pct === null ? copy.checking : stats.pct === 100 ? copy.tipAll : stats.pct === 0 ? copy.tipZero
    : selected === "all" && ranks.length >= 2 && best.pct! - worst.pct! >= 50
      ? copy.disagreement(best.label, best.cited, best.resolved, worst.label, worst.cited)
      : stats.pct >= 80 ? copy.tipOften : copy.tipSome;
  if (stats.avgPosition !== null) text += copy.tipPosition(formatPosition(stats.avgPosition));
  return { text, muted: copy.tipCount(stats.cited, stats.resolved) };
}
export function chip(pct: number | null, resolved: number) {
  if (pct === null || resolved < 3) return null;
  return pct >= 80 ? copy.strong : pct <= 35 ? copy.opportunity : copy.growing;
}
export function defaultOpenQuestion(groups: { pct: number | null }[]) {
  let index: number | null = null;
  groups.forEach((item, i) => { if (item.pct !== null && item.pct < 100 && (index === null || item.pct < groups[index].pct!)) index = i; });
  return index;
}
export function orderAnswers(rows: ResultRow[]): ResultRow[] {
  const rank = (cited: boolean | null) => cited === true ? 0 : cited === false ? 1 : 2;
  return [...rows].sort((a, b) => rank(a.cited) - rank(b.cited) || a.repetition - b.repetition || (a.question_id < b.question_id ? -1 : a.question_id > b.question_id ? 1 : 0));
}
export function paintStrip(rows: ResultRow[], engineOrder: readonly string[]): { engine: string | null; cited: boolean | null }[] {
  const known = rows.filter(row => engineOrder.includes(row.engine));
  return [
    ...engineOrder.flatMap(engine => known.filter(row => row.engine === engine && row.cited === true).map(() => ({ engine, cited: true }))),
    ...known.filter(row => row.cited === false).map(() => ({ engine: null, cited: false })),
    ...known.filter(row => row.cited === null).map(() => ({ engine: null, cited: null })),
  ];
}
