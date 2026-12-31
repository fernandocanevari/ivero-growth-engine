import { ENGINES } from "../monitoramento/results-model";

export type DominanceCompany = { name: string };
export type DominanceRow = { reading_id: string; question_id: string; engine: string; repetition: number; cited: boolean | null; brand_position: number | null; companies: DominanceCompany[] };
export type DominanceEntry = { key: string; name: string; count: number; pct: number | null; registered: boolean; brand: boolean };
export type RankedDominanceEntry = DominanceEntry & { rank: number };
export type PositionKind = "absent" | "tied" | "close-lead" | "lead" | "close-behind" | "behind";
export type DominancePosition = { kind: PositionKind; rank: number; leader: DominanceEntry | null; tiedCount: number };
export type DominanceEngine = { id: string; label: string; color: string; total: number; brandCount: number; pending: number; brand: DominanceEntry; others: DominanceEntry[]; ranking: RankedDominanceEntry[]; visible: RankedDominanceEntry[]; hiddenCount: number; position: DominancePosition };
export type DominanceSummary = { total: number; brandCount: number; pct: number | null; ranking: RankedDominanceEntry[]; visible: RankedDominanceEntry[]; engines: string[] };
export type Dominance = { engines: DominanceEngine[]; summary: DominanceSummary; pending: number };

/** R2: names that are never treated as competitors (regulators, public development banks, search engines, AIs, review sites). */
export const NON_COMPETITOR_NAMES = ["banco central", "bacen", "bndes", "banco nacional de desenvolvimento", "fgc", "fgcoop", "fundo garantidor", "cvm", "susep", "procon", "senacon", "cade", "receita federal", "gov br", "consumidor gov", "reclame aqui", "conselho", "crm", "crmv", "cfm", "cfmv", "cfo", "oab", "google", "bing", "yahoo", "wikipedia", "chatgpt", "openai", "gemini", "perplexity"] as const;
/** R3: a name equal to a base name plus one of these words belongs to the same company. */
export const NAME_SUFFIXES = ["empresas", "emps", "empresarial", "pj", "pf", "mei", "digital", "unibanco"] as const;
export const TOP_ROWS = 6;
export const SUMMARY_ROWS = 4;

/** R1 */
export function normalizeName(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
const startsWithWord = (name: string, base: string) => !!base && (name === base || name.startsWith(`${base} `));
const sameCompany = (name: string, base: string) => !!base && (name === base || NAME_SUFFIXES.some(suffix => name === `${base} ${suffix}`));

export function isNonCompetitor(name: string): boolean {
  const normalized = normalizeName(name);
  return NON_COMPETITOR_NAMES.some(entry => startsWithWord(normalized, entry));
}
export function belongsTo(name: string, base: string): boolean {
  return sameCompany(normalizeName(name), normalizeName(base));
}

export function parseCompanies(value: unknown): DominanceCompany[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is { name: string } => !!item && typeof item === "object" && !Array.isArray(item) && typeof (item as { name?: unknown }).name === "string")
    .map(item => ({ name: item.name }));
}

type Group = { key: string; name: string; registered: boolean };
type Registered = { name: string; norm: string };

function registeredList(competitors: string[], brandNorm: string): Registered[] {
  const seen = new Set<string>();
  return competitors.map(name => ({ name, norm: normalizeName(name) }))
    .filter(item => item.norm && !startsWithWord(item.norm, brandNorm) && !seen.has(item.norm) && !!seen.add(item.norm));
}

/** R3: maps each normalized name to its company group. */
export function buildGroups(names: string[], competitors: string[], brandName = ""): Map<string, Group> {
  const registered = registeredList(competitors, normalizeName(brandName));
  const present = new Map<string, string>();
  for (const name of names) { const norm = normalizeName(name); if (norm && !present.has(norm)) present.set(norm, name); }
  const groups = new Map<string, Group>();
  for (const norm of present.keys()) {
    const match = registered.find(item => sameCompany(norm, item.norm));
    if (match) { groups.set(norm, { key: `r:${match.norm}`, name: match.name, registered: true }); continue; }
    let base = norm;
    for (const candidate of present.keys()) if (candidate.length < base.length && sameCompany(norm, candidate)) base = candidate;
    groups.set(norm, { key: `u:${base}`, name: present.get(base)!, registered: false });
  }
  return groups;
}

const byCount = (a: DominanceEntry, b: DominanceEntry) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR");
const percent = (count: number, total: number) => total ? count / total * 100 : null;

/** R5: compares counts, never rounded percentages. `others` must already be sorted by count. */
export function positionOf(brandCount: number, others: DominanceEntry[]): DominancePosition {
  const sorted = [...others].sort(byCount);
  const leader = sorted[0] ?? null;
  const top = leader?.count ?? 0;
  const rank = 1 + sorted.filter(item => item.count > brandCount).length;
  const tiedCount = sorted.filter(item => item.count === brandCount).length;
  const gap = brandCount - top;
  const kind: PositionKind = brandCount === 0 ? "absent" : !leader || top === 0 ? "lead" : gap === 0 ? "tied"
    : gap >= 3 ? "lead" : gap > 0 ? "close-lead" : gap >= -2 ? "close-behind" : "behind";
  return { kind, rank, leader: leader && leader.count > 0 ? leader : null, tiedCount };
}

/** R6: one ranking; equal counts share the number of strictly greater entries + 1. */
export function buildRanking(brand: DominanceEntry, others: DominanceEntry[]): RankedDominanceEntry[] {
  const sorted = [brand, ...others].sort((a, b) => b.count - a.count || Number(b.brand) - Number(a.brand) || a.name.localeCompare(b.name, "pt-BR"));
  return sorted.map(entry => ({ ...entry, rank: 1 + sorted.findIndex(item => item.count === entry.count) }));
}

/** R7/R10: top rows, then the brand if outside; no privileged competitor slots. */
export function splitVisible(ranking: RankedDominanceEntry[], limit = TOP_ROWS, hideRegisteredZero = true): { visible: RankedDominanceEntry[]; hiddenCount: number } {
  const visible = ranking.slice(0, limit).filter(entry => !hideRegisteredZero || !entry.registered || entry.count > 0);
  const brand = ranking.find(entry => entry.brand);
  if (brand && !visible.some(entry => entry.brand)) visible.push(brand);
  return { visible, hiddenCount: ranking.length - visible.length };
}

export function buildDominance(rows: DominanceRow[], competitors: string[], brandName: string): Dominance {
  const brandNorm = normalizeName(brandName);
  const registered = registeredList(competitors, brandNorm);
  const known = rows.filter(row => ENGINES.some(engine => engine.id === row.engine));
  const resolved = known.filter(row => row.cited !== null);
  const kept = (name: string) => {
    const norm = normalizeName(name);
    if (!norm || startsWithWord(norm, brandNorm)) return false;
    if (registered.some(item => sameCompany(norm, item.norm))) return true;
    return !isNonCompetitor(name);
  };
  const groups = buildGroups(resolved.flatMap(row => row.companies.map(company => company.name)).filter(kept), competitors, brandName);
  const combined = new Map<string, DominanceEntry>();
  registered.forEach(item => combined.set(`r:${item.norm}`, { key: `r:${item.norm}`, name: item.name, count: 0, pct: null, registered: true, brand: false }));
  const engines = ENGINES.filter(engine => known.some(row => row.engine === engine.id)).map(engine => {
    const engineRows = known.filter(row => row.engine === engine.id);
    const answered = engineRows.filter(row => row.cited !== null);
    const total = answered.length, brandCount = answered.filter(row => row.cited === true).length;
    const counts = new Map<string, number>();
    for (const row of answered) {
      const keys = new Set(row.companies.map(company => company.name).filter(kept).map(name => groups.get(normalizeName(name))!.key));
      keys.forEach(key => counts.set(key, (counts.get(key) ?? 0) + 1));
    }
    const entries = new Map<string, DominanceEntry>();
    registered.forEach(item => entries.set(`r:${item.norm}`, { key: `r:${item.norm}`, name: item.name, count: 0, pct: null, registered: true, brand: false }));
    for (const group of groups.values()) if (counts.get(group.key)) entries.set(group.key, { key: group.key, name: group.name, count: 0, pct: null, registered: group.registered, brand: false });
    const others = [...entries.values()].map(entry => ({ ...entry, count: counts.get(entry.key) ?? 0, pct: percent(counts.get(entry.key) ?? 0, total) })).sort(byCount);
    others.forEach(entry => { const sum = combined.get(entry.key); combined.set(entry.key, { ...entry, count: (sum?.count ?? 0) + entry.count }); });
    const brand: DominanceEntry = { key: "brand", name: brandName, count: brandCount, pct: percent(brandCount, total), registered: false, brand: true };
    const ranking = buildRanking(brand, others);
    return { id: engine.id, label: engine.label, color: engine.color, total, brandCount, pending: engineRows.length - total, brand, others, ranking, ...splitVisible(ranking), position: positionOf(brandCount, others) };
  });
  const total = engines.reduce((sum, engine) => sum + engine.total, 0);
  const brandCount = engines.reduce((sum, engine) => sum + engine.brandCount, 0);
  const brand: DominanceEntry = { key: "brand", name: brandName, count: brandCount, pct: percent(brandCount, total), registered: false, brand: true };
  const ranking = engines.length ? buildRanking(brand, [...combined.values()].map(entry => ({ ...entry, pct: percent(entry.count, total) }))) : [];
  const { visible } = splitVisible(ranking, SUMMARY_ROWS, false);
  return { engines, pending: engines.reduce((sum, engine) => sum + engine.pending, 0), summary: { total, brandCount, pct: percent(brandCount, total), ranking, visible, engines: engines.map(engine => engine.label) } };
}
