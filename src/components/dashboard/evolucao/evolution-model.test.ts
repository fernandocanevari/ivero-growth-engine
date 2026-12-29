import { describe, expect, it } from "vitest";
import { buildEvolution, changePoints, comparable, direction, type EvolutionRow } from "./evolution-model";

const readings = [
  { id: "new", status: "completed", started_at: "2026-12-28T12:00:00Z", finished_at: "2026-12-28T13:00:00Z" },
  { id: "old", status: "partial", started_at: "2026-12-08T12:00:00Z", finished_at: null },
];
const questions = [{ id: "b", texto: "Segunda?", created_at: "2026-12-01" }, { id: "a", texto: "Primeira?", created_at: "2026-12-01" }];
const row = (reading_id: string, question_id: string, cited: boolean | null, engine = "chatgpt"): EvolutionRow => ({ reading_id, question_id, cited, engine, repetition: 1, brand_position: cited ? 2 : null });
describe("evolution model", () => {
  it("orders dates and questions without mutation, with overall and per-engine metrics", () => {
    const rows = [row("old", "a", true), row("old", "b", false, "google_ai"), row("new", "b", true, "google_ai"), row("new", "a", true)];
    const original = structuredClone({ readings, rows, questions });
    const points = buildEvolution(readings, rows, questions);
    expect(points.map(point => point.id)).toEqual(["old", "new"]);
    expect(points.map(point => point.overall.pct)).toEqual([50, 100]);
    expect(points[0].date).toBe(readings[1].started_at);
    expect(points[1].date).toBe(readings[0].finished_at);
    expect(points[0].engines.map(engine => [engine.id, engine.pct])).toEqual([["chatgpt", 100], ["google_ai", 0]]);
    expect(points[1].questions.map(question => question.id)).toEqual(["a", "b"]);
    expect({ readings, rows, questions }).toEqual(original);
  });
  it.each([[60, 67, 7, "up"], [67, 60, -7, "down"], [67, 67, 0, "same"], [60.4, 66.6, 7, "up"], [60.4, 60.49, 0, "same"]] as const)("rounded %s to %s gives %s points, %s", (before, after, change, trend) => {
    expect(changePoints(before, after)).toBe(change); expect(direction(changePoints(before, after))).toBe(trend);
  });
  it("compares identical sets regardless of insertion order, not just size", () => {
    expect(comparable({ questionIds: new Set(["a", "b"]) }, { questionIds: new Set(["b", "a"]) })).toBe(true);
    expect(comparable({ questionIds: new Set(["a", "b"]) }, { questionIds: new Set(["a", "c"]) })).toBe(false);
    expect(comparable({ questionIds: new Set(["a"]) }, { questionIds: new Set(["a", "b"]) })).toBe(false);
  });
  it("computes per-question changes from resolved answers only", () => {
    const points = buildEvolution(readings, [row("old", "a", true), row("old", "a", false), row("new", "a", true), row("new", "a", null)], questions);
    expect(points[1].overall).toMatchObject({ pct: 100, resolved: 1, pending: 1, avgPosition: 2 });
    expect(changePoints(points[0].questions[0].pct, points[1].questions[0].pct)).toBe(50);
  });
  it("ignores unknown engines in all metrics and question-id sets", () => {
    const point = buildEvolution([readings[0]], [row("new", "a", false), row("new", "b", true, "unknown")], questions)[0];
    expect(point.overall).toMatchObject({ total: 1, pct: 0 }); expect([...point.questionIds]).toEqual(["a"]);
    expect(point.engines.map(engine => engine.id)).toEqual(["chatgpt"]);
  });
  it("handles empty and all-pending input without division by zero", () => {
    expect(buildEvolution([], [], [])).toEqual([]);
    const empty = buildEvolution([readings[0]], [], [])[0];
    expect(empty.overall.pct).toBeNull(); expect(empty.overall.avgPosition).toBeNull(); expect(empty.questions).toEqual([]);
    expect(buildEvolution([readings[0]], [row("new", "a", null)], questions)[0].overall.pct).toBeNull();
    expect(changePoints(null, 67)).toBeNull(); expect(changePoints(67, null)).toBeNull(); expect(direction(null)).toBe("same");
  });
});