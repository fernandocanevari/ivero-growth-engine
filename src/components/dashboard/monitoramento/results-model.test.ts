import { describe, it, expect } from "vitest";
import { group, formatPosition, formatPercent, headline, tip, chip, defaultOpenQuestion, type ResultRow } from "./results-model";
const row = (cited: boolean | null, engine = "chatgpt", brand_position: number | null = null): ResultRow => ({ question_id: "q", engine, repetition: 1, cited, brand_position });
describe("results calculations", () => {
  it("excludes pending, unknown engines and non-cited positions", () => {
    expect(group([row(true, "chatgpt", 2), row(true), row(false, "google_ai", 99), row(null), row(true, "other", 1)])).toEqual({ total: 4, resolved: 3, cited: 2, pending: 1, pct: 67, avgPosition: 2 });
    expect(group([])).toEqual({ total: 0, resolved: 0, cited: 0, pending: 0, pct: null, avgPosition: null });
    expect(group([row(null)]).pct).toBeNull();
  });
  it("formats positions and percentages", () => { expect(formatPosition(2.17)).toBe("2,2"); expect(formatPosition(null)).toBe("—"); expect(formatPercent(60)).toBe("60%"); expect(formatPercent(null)).toBe("—"); });
  it("all/one headlines and divergence", () => {
    const rows = [row(true), row(false), row(true, "google_ai"), row(true, "google_ai")];
    expect(headline(rows, "Marca")).toBe("Em 75% das respostas das IAs, Marca apareceu. O Google IA lembrou mais da marca do que o ChatGPT.");
    expect(headline(rows, "Marca", "chatgpt")).toBe("Quando perguntamos ao ChatGPT, Marca apareceu em 50% das respostas.");
    expect(headline([row(true), row(true, "google_ai")], "Marca")).toBe("Em 100% das respostas das IAs, Marca apareceu.");
  });
  it("zero/null headlines", () => { expect(headline([row(false)], "Marca")).toBe("Nesta verificação, nenhuma das respostas citou Marca."); expect(headline([row(false)], "Marca", "chatgpt")).toBe("Nenhuma das respostas do ChatGPT citou Marca."); expect(headline([row(null)], "Marca")).toBe("Ainda estamos conferindo as respostas."); });
  it("tips by numbers with optional position and muted count", () => {
    expect(tip([row(true, "chatgpt", 2)]).text).toBe("Em todas as respostas. É um ponto forte. Quando citada, veio em média na 2,0ª posição da lista de empresas.");
    expect(tip([row(false)]).text).toBe("A marca ficou de fora de todas as respostas.");
    expect(tip([row(true), row(true), row(false, "google_ai"), row(false, "google_ai")]).text).toBe("As IAs discordam: ChatGPT citou a marca em 2 das 2 vezes e Google IA em 0.");
    expect(tip([row(true), row(true), row(true), row(true), row(false)]).text).toBe("Quase sempre citada.");
    expect(tip([row(true), row(false)]).text).toBe("A marca apareceu em parte das respostas.");
    expect(tip([row(null)]).muted).toBe("0 de 0 respostas citaram a marca.");
    expect(tip([row(true), row(false, "google_ai")], "chatgpt").text).toBe("Em todas as respostas. É um ponto forte.");
  });
  it("chips require three resolved and inclusive thresholds", () => { expect(chip(80, 3)).toBe("Ponto forte"); expect(chip(35, 3)).toBe("Oportunidade"); expect(chip(79, 3)).toBe("Pode crescer"); expect(chip(36, 3)).toBe("Pode crescer"); expect(chip(100, 2)).toBeNull(); expect(chip(0, 2)).toBeNull(); expect(chip(null, 3)).toBeNull(); });
  it("opens lowest below 100, first tie, not all full or pending", () => { expect(defaultOpenQuestion([{ pct: 100 }, { pct: null }, { pct: 20 }, { pct: 20 }])).toBe(2); expect(defaultOpenQuestion([{ pct: 100 }, { pct: null }])).toBeNull(); expect(defaultOpenQuestion([{ pct: null }])).toBeNull(); });
  it("divergence threshold is 15 points", () => { const rows = Array.from({ length: 100 }, (_, i) => row(i < 60)).concat(Array.from({ length: 100 }, (_, i) => row(i < 45, "google_ai"))); expect(headline(rows, "Marca")).toContain("lembrou mais"); rows[160].cited = true; expect(headline(rows, "Marca")).not.toContain("lembrou mais"); });
});

import { orderAnswers } from "./results-model";
describe("P195 answer ordering", () => {
  it("groups cited, not cited and pending while sorting repetitions and question ties", () => {
    const rows: ResultRow[] = [
      { ...row(null), question_id: "b", repetition: 2 },
      { ...row(false), question_id: "b", repetition: 1 },
      { ...row(true), question_id: "b", repetition: 1 },
      { ...row(true), question_id: "a", repetition: 2 },
      { ...row(null), question_id: "a", repetition: 1 },
      { ...row(false), question_id: "a", repetition: 1 },
      { ...row(true), question_id: "a", repetition: 1 },
    ];
    expect(orderAnswers(rows).map(r => [r.cited, r.repetition, r.question_id])).toEqual([
      [true, 1, "a"], [true, 1, "b"], [true, 2, "a"],
      [false, 1, "a"], [false, 1, "b"], [null, 1, "a"], [null, 2, "b"],
    ]);
    expect(orderAnswers([...rows].reverse())).toEqual(orderAnswers(rows));
  });
  it("returns a new array without mutating, dropping or changing rows, including unknown engines", () => {
    const rows = [row(null), row(false), row(true), row(true, "unknown")];
    const snapshot = structuredClone(rows);
    rows.forEach(Object.freeze); Object.freeze(rows);
    const ordered = orderAnswers(rows);
    expect(ordered).not.toBe(rows);
    expect(rows).toEqual(snapshot);
    expect(ordered).toHaveLength(rows.length);
    rows.forEach(r => expect(ordered).toContain(r));
    expect(group(ordered)).toEqual(group(rows));
    expect(orderAnswers([])).toEqual([]);
  });
});

describe("P196 middle-range chip", () => {
  it("labels every range and keeps the resolved and null guards", () => {
    expect(chip(80, 3)).toBe("Ponto forte"); expect(chip(100, 3)).toBe("Ponto forte");
    expect(chip(36, 3)).toBe("Pode crescer"); expect(chip(50, 3)).toBe("Pode crescer"); expect(chip(79, 3)).toBe("Pode crescer");
    expect(chip(35, 3)).toBe("Oportunidade"); expect(chip(0, 3)).toBe("Oportunidade");
    expect(chip(null, 3)).toBeNull(); expect(chip(null, 0)).toBeNull();
    for (const pct of [0, 35, 36, 50, 79, 80, 100]) for (const resolved of [0, 1, 2]) expect(chip(pct, resolved)).toBeNull();
  });
});

describe("P198 paintStrip", () => {
  const engines = ["chatgpt", "google_ai"] as const;
  const input = (chat: number, google: number) => engines.flatMap((engine, i) => Array.from({ length: 3 }, (_, r) => ({ ...row(r < [chat, google][i], engine), repetition: r + 1 })));
  it.each([
    [2, 3, ["chatgpt", "chatgpt", "google_ai", "google_ai", "google_ai", null]],
    [1, 1, ["chatgpt", "google_ai", null, null, null, null]],
    [0, 0, [null, null, null, null, null, null]],
  ] as const)("paints %s ChatGPT and %s Google citations from the left", async (chat, google, expected) => {
    const { paintStrip } = await import("./results-model");
    const painted = paintStrip(input(chat, google), engines);
    expect(painted).toEqual(expected.map(engine => ({ engine, cited: engine !== null })));
    expect(painted).toHaveLength(6);
  });
  it("puts pending last, ignores unknown engines and never mutates known input rows", async () => {
    const { paintStrip } = await import("./results-model");
    const rows = [row(null), row(false, "google_ai"), row(true, "unknown"), row(true, "google_ai"), row(false), row(null, "google_ai")];
    const snapshot = structuredClone(rows); rows.forEach(Object.freeze); Object.freeze(rows);
    const expected = [{ engine: "google_ai", cited: true }, { engine: null, cited: false }, { engine: null, cited: false }, { engine: null, cited: null }, { engine: null, cited: null }];
    expect(paintStrip(rows, engines)).toEqual(expected);
    expect(paintStrip([...rows].reverse(), engines)).toEqual(expected);
    expect(paintStrip(rows, engines)).toHaveLength(rows.filter(r => engines.some(e => e === r.engine)).length);
    expect(rows).toEqual(snapshot); expect(paintStrip([], engines)).toEqual([]);
  });
  it("uses engineOrder including Claude and respects a single engine scope", async () => {
    const { paintStrip } = await import("./results-model");
    const rows = [row(true, "claude"), row(false), row(true, "google_ai"), row(true)];
    expect(paintStrip(rows, [...engines, "claude"])).toEqual([{ engine: "chatgpt", cited: true }, { engine: "google_ai", cited: true }, { engine: "claude", cited: true }, { engine: null, cited: false }]);
    expect(paintStrip(rows, ["claude", "google_ai", "chatgpt"]).map(s => s.engine)).toEqual(["claude", "google_ai", "chatgpt", null]);
    expect(paintStrip(rows, ["chatgpt"])).toEqual([{ engine: "chatgpt", cited: true }, { engine: null, cited: false }]);
  });
});
