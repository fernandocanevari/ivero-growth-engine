import { describe, it, expect } from "vitest";
import { overlap, sameFirst, top3Common, compareModels, selfComparison, health, runMessage, uniqueDomains, type CalibrationRun } from "./calibration-compare";

const run = (o: Partial<CalibrationRun>): CalibrationRun => ({ id: Math.random().toString(), run_date: "2026-12-20", question_id: "q1", question_text: "P", path: "search", model: "gpt-4o-mini", status: "ok", error: null, answer_text: "texto", cited_domains: [], input_tokens: 10, output_tokens: 5, cost_usd: 0.01, duration_ms: 1000, ...o });

describe("domain comparison", () => {
  it("treats empty lists as no data, not as agreement", () => {
    expect(overlap([], [])).toBeNull();
    expect(overlap(null, ["a.com.br"])).toBe(0);
    expect(sameFirst([], ["a.com.br"])).toBeNull();
    expect(top3Common([], [])).toBe(0);
  });
  it("ignores duplicates, case and the www prefix", () => {
    expect(uniqueDomains(["WWW.Netshoes.com.br", "netshoes.com.br", "https://www.centauro.com.br/x"])).toEqual(["netshoes.com.br", "centauro.com.br"]);
    expect(overlap(["Netshoes.com.br", "netshoes.com.br", "a.com"], ["www.netshoes.com.br", "b.com"])).toBeCloseTo(1 / 3);
    expect(sameFirst(["WWW.Amazon.com.br"], ["amazon.com.br", "x.com"])).toBe(true);
  });
  it("counts only coincidences inside both top 3 lists", () => {
    expect(top3Common(["a", "b", "c", "d"], ["d", "c", "b", "a"])).toBe(2);
    expect(top3Common(["a", "a", "b", "c"], ["c", "b", "a"])).toBe(3);
  });
  it("averages Luna vs current per day and over all days, only where both answered", () => {
    const rows = [
      run({ model: "gpt-4o-mini", cited_domains: ["a", "b"] }), run({ model: "gpt-6-luna", cited_domains: ["a", "c"] }),
      run({ question_id: "q2", model: "gpt-4o-mini", cited_domains: ["x"] }), run({ question_id: "q2", model: "gpt-6-luna", cited_domains: ["x"] }),
      run({ question_id: "q3", model: "gpt-4o-mini", cited_domains: ["z"] }),
      run({ question_id: "q4", model: "gpt-6-luna", status: "error", cited_domains: ["z"] }),
      run({ path: "plain", model: "gpt-6-luna", cited_domains: [] }),
    ];
    const result = compareModels(rows);
    expect(result.overall.pairs).toBe(2);
    expect(result.overall.overlap).toBeCloseTo((1 / 3 + 1) / 2);
    expect(result.overall.sameFirstRate).toBe(1);
    expect(result.overall.top3).toBe(1);
    expect(result.byDay).toHaveLength(1);
  });
  it("compares each model with itself on the next day with data", () => {
    const rows = [
      run({ cited_domains: ["a", "b"] }), run({ run_date: "2026-12-21", cited_domains: ["a", "c"] }),
      run({ model: "gpt-6-luna", cited_domains: ["x"] }), run({ model: "gpt-6-luna", run_date: "2026-12-21", cited_domains: ["y"] }),
      run({ run_date: "2026-12-22", cited_domains: ["a", "c"] }),
    ];
    const old = selfComparison(rows, "gpt-4o-mini");
    expect(old.pairs).toBe(2);
    expect(old.overlap).toBeCloseTo((1 / 3 + 1) / 2);
    expect(selfComparison(rows, "gpt-6-luna")).toMatchObject({ pairs: 1, overlap: 0, sameFirstRate: 0 });
    expect(selfComparison([run({})], "gpt-4o-mini").pairs).toBe(0);
  });
});

describe("health and run messages", () => {
  it("summarizes calls, errors, empty answers, tokens, cost and duration per model and path", () => {
    const rows = [run({ path: "plain", model: "gpt-6-luna", cost_usd: "0.02", duration_ms: 3000 }), run({ path: "plain", model: "gpt-6-luna", status: "error", answer_text: "", cost_usd: 0, duration_ms: 1000 }), run({ path: "plain", model: "gpt-6-luna", status: "running" })];
    expect(health(rows).find((h) => h.model === "gpt-6-luna" && h.path === "plain")).toMatchObject({ calls: 2, errors: 1, empty: 1, tokens: 15, cost: 0.01, duration: 2000 });
  });
  it("tells the admin what to do next", () => {
    expect(runMessage({ enabled: true, done: 20, remaining: 12 })).toBe("Faltam 12 chamadas. Clique de novo para continuar.");
    expect(runMessage({ enabled: true, done: 0, remaining: 0 })).toBe("Hoje já foi rodado.");
    expect(runMessage({ enabled: true, done: 80, remaining: 0 })).toBe("Rodada de hoje concluída.");
    expect(runMessage({ enabled: false })).toBe("A comparação está desligada na configuração.");
  });
});
