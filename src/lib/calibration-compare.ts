// Pure calculations for the internal ChatGPT calibration page (admin only).
export type CalibrationRun = {
  id: string; run_date: string; question_id: string; question_text: string; path: string; model: string;
  status: string; error: string | null; answer_text: string; cited_domains: string[] | null;
  input_tokens: number; output_tokens: number; cost_usd: number | string; duration_ms: number; created_at?: string;
};
export const OLD_MODEL = "gpt-4o-mini";
export const NEW_MODEL = "gpt-6-luna";

export function normalizeDomainKey(value: string): string {
  let d = value.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0];
  while (d.startsWith("www.")) d = d.slice(4);
  return d;
}
export function uniqueDomains(list: string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of list ?? []) { const d = normalizeDomainKey(raw); if (d && !out.includes(d)) out.push(d); }
  return out;
}
/** Domains in common / distinct domains in the union. Null when both lists are empty. */
export function overlap(a: string[] | null | undefined, b: string[] | null | undefined): number | null {
  const x = uniqueDomains(a), y = uniqueDomains(b);
  const union = new Set([...x, ...y]);
  if (!union.size) return null;
  return x.filter((d) => y.includes(d)).length / union.size;
}
/** Same first cited domain. Null when either list is empty. */
export function sameFirst(a: string[] | null | undefined, b: string[] | null | undefined): boolean | null {
  const x = uniqueDomains(a), y = uniqueDomains(b);
  if (!x.length || !y.length) return null;
  return x[0] === y[0];
}
/** How many of the top 3 domains appear in both top 3 lists (0–3). */
export function top3Common(a: string[] | null | undefined, b: string[] | null | undefined): number {
  const x = uniqueDomains(a).slice(0, 3), y = uniqueDomains(b).slice(0, 3);
  return x.filter((d) => y.includes(d)).length;
}

export type PairMetrics = { overlap: number | null; sameFirst: boolean | null; top3: number };
export function pairMetrics(a: string[] | null | undefined, b: string[] | null | undefined): PairMetrics {
  return { overlap: overlap(a, b), sameFirst: sameFirst(a, b), top3: top3Common(a, b) };
}

function mean(values: number[]): number | null { return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null; }
export type Aggregate = { pairs: number; overlap: number | null; sameFirstRate: number | null; top3: number | null };
export function aggregate(items: PairMetrics[]): Aggregate {
  return {
    pairs: items.length,
    overlap: mean(items.flatMap((m) => m.overlap === null ? [] : [m.overlap])),
    sameFirstRate: mean(items.flatMap((m) => m.sameFirst === null ? [] : [m.sameFirst ? 1 : 0])),
    top3: mean(items.map((m) => m.top3)),
  };
}

/** Successful search answers indexed by day → question → model. */
function searchIndex(rows: CalibrationRun[]) {
  const index = new Map<string, Map<string, Map<string, CalibrationRun>>>();
  for (const r of rows) {
    if (r.path !== "search" || r.status !== "ok") continue;
    const day = index.get(r.run_date) ?? new Map();
    const q = day.get(r.question_id) ?? new Map();
    q.set(r.model, r); day.set(r.question_id, q); index.set(r.run_date, day);
  }
  return index;
}
export function searchDays(rows: CalibrationRun[]): string[] { return [...searchIndex(rows).keys()].sort(); }

/** Luna vs current model, same day and question. */
export function compareModels(rows: CalibrationRun[]) {
  const index = searchIndex(rows);
  const byDay = [...index.keys()].sort().map((day) => {
    const items: (PairMetrics & { question_id: string })[] = [];
    for (const [question_id, models] of index.get(day)!) {
      const a = models.get(OLD_MODEL), b = models.get(NEW_MODEL);
      if (a && b) items.push({ question_id, ...pairMetrics(a.cited_domains, b.cited_domains) });
    }
    return { day, ...aggregate(items), items };
  });
  const all = byDay.flatMap((d) => d.items);
  const questions = [...new Set(all.map((i) => i.question_id))].map((question_id) => ({ question_id, ...aggregate(all.filter((i) => i.question_id === question_id)) }));
  return { byDay, overall: aggregate(all), questions };
}

/** Same model against itself on consecutive days with data (D vs next day), per question. */
export function selfComparison(rows: CalibrationRun[], model: string): Aggregate {
  const index = searchIndex(rows);
  const days = [...index.keys()].sort();
  const items: PairMetrics[] = [];
  for (let i = 0; i + 1 < days.length; i++) {
    for (const [question, models] of index.get(days[i])!) {
      const a = models.get(model), b = index.get(days[i + 1])!.get(question)?.get(model);
      if (a && b) items.push(pairMetrics(a.cited_domains, b.cited_domains));
    }
  }
  return aggregate(items);
}

export type Health = { model: string; path: string; calls: number; errors: number; empty: number; tokens: number | null; cost: number | null; duration: number | null };
export function health(rows: CalibrationRun[]): Health[] {
  const out: Health[] = [];
  for (const model of [OLD_MODEL, NEW_MODEL]) for (const path of ["plain", "search"]) {
    const runs = rows.filter((r) => r.model === model && r.path === path && r.status !== "running");
    out.push({ model, path, calls: runs.length,
      errors: runs.filter((r) => r.status === "error").length,
      empty: runs.filter((r) => !r.answer_text?.trim()).length,
      tokens: mean(runs.map((r) => (r.input_tokens ?? 0) + (r.output_tokens ?? 0))),
      cost: mean(runs.map((r) => Number(r.cost_usd ?? 0))),
      duration: mean(runs.map((r) => r.duration_ms ?? 0)) });
  }
  return out;
}

export type RunOutcome = { enabled?: boolean; done?: number; remaining?: number; capped?: boolean };
export function runMessage(result: RunOutcome): string {
  if (result.enabled === false) return "A comparação está desligada na configuração.";
  const remaining = result.remaining ?? 0;
  if (remaining > 0 && result.capped) return `Limite de 80 chamadas de hoje atingido. Faltam ${remaining} chamadas, que ficam para amanhã.`;
  if (remaining > 0) return `Faltam ${remaining} chamadas. Clique de novo para continuar.`;
  if (!result.done) return "Hoje já foi rodado.";
  return "Rodada de hoje concluída.";
}
