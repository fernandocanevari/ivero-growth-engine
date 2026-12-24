import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  chargeSimulationResults,
  checkSimulationQuota,
  diagnosticEngines,
  estimatedCostUsd,
  extractTokenUsage,
  isInRolling30DayWindow,
  rolling30DayWindow,
  simulationFitsAgainAt,
  simulatorEngines,
} from "./quota.ts";

const configured = ["ChatGPT", "Gemini", "Google Modo IA", "Claude"];
const reset = "2027-01-01T03:00:00.000Z";

Deno.test("P170 quota: insufficient remaining blocks before provider calls", () => {
  assertEquals(checkSimulationQuota(60, 59, 2, reset), {
    allowed: false,
    error: "quota_exceeded",
    needed: 2,
    remaining: 1,
    limit: 60,
    resets_at: reset,
  });
});

Deno.test("P170 quota: exact fit is allowed and leaves zero", () => {
  assertEquals(checkSimulationQuota(60, 58, 2, reset), { allowed: true, remaining: 0 });
});

Deno.test("P170 charge: partial failure charges only successful simulations", () => {
  const charge = chargeSimulationResults([
    { model: "ChatGPT" },
    { model: "Gemini", error: true, errorMessage: "Falha" },
    { model: "Claude" },
  ]);
  assertEquals(charge, {
    charged: 2,
    countedByEngine: { ChatGPT: true, Gemini: false, Claude: true },
  });
});

Deno.test("P170 charge: total failure charges zero", () => {
  assertEquals(chargeSimulationResults([
    { model: "ChatGPT", error: true },
    { model: "Gemini", error: true },
  ]).charged, 0);
});

Deno.test("P170 engines: admin bypasses the plan list but not configured keys", () => {
  assertEquals(simulatorEngines(["ChatGPT", "Gemini"], ["ChatGPT"], true), ["ChatGPT", "Gemini"]);
});

Deno.test("P170 engines: anonymous diagnostics never include Claude, even when requested", () => {
  assertEquals(diagnosticEngines(configured, false, ["Claude"]), ["ChatGPT", "Gemini"]);
  assertEquals(diagnosticEngines(configured, false), ["ChatGPT", "Gemini"]);
});

Deno.test("P170 engines: each plan uses its exact engine list", () => {
  assertEquals(simulatorEngines(configured, ["ChatGPT", "Gemini"]), ["ChatGPT", "Gemini"]);
  assertEquals(simulatorEngines(configured, ["ChatGPT", "Gemini", "Claude"]), ["ChatGPT", "Gemini", "Claude"]);
  assertEquals(simulatorEngines(configured, ["ChatGPT", "Gemini", "Claude", "Google Modo IA"]), configured);
});

Deno.test("P170 engines: logged diagnostic accepts only known requested ids", () => {
  assertEquals(diagnosticEngines(configured, true, ["Claude", "unknown", "ChatGPT"]), ["ChatGPT", "Claude"]);
});

Deno.test("P170-c rolling window: start is exactly now minus 30 days", () => {
  const now = new Date("2026-12-31T12:00:00.000Z");
  assertEquals(rolling30DayWindow(now).start.toISOString(), "2026-12-01T12:00:00.000Z");
});

Deno.test("P170-c rolling window: 29 days 23 hours counts, exact boundary and older do not", () => {
  const now = new Date("2026-12-31T12:00:00.000Z");
  const start = rolling30DayWindow(now).start;
  assertEquals(isInRolling30DayWindow(new Date(start.getTime() + 60 * 60 * 1000), now), true);
  assertEquals(isInRolling30DayWindow(start, now), false);
  assertEquals(isInRolling30DayWindow(new Date(start.getTime() - 1), now), false);
});

Deno.test("P170-c rolling window: spending everything on day 1 releases on day 1 plus 30 days", () => {
  const release = simulationFitsAgainAt(["2027-01-01T12:00:00.000Z"], 2, 2, 1);
  assertEquals(release?.toISOString(), "2027-01-31T12:00:00.000Z");
});

Deno.test("P170-c rolling window: needed 4 with remaining 2 fits when the second oldest row releases", () => {
  const release = simulationFitsAgainAt([
    "2027-01-03T12:00:00.000Z",
    "2027-01-01T12:00:00.000Z",
    "2027-01-02T12:00:00.000Z",
  ], 10, 8, 4);
  assertEquals(release?.toISOString(), "2027-02-01T12:00:00.000Z");
});

Deno.test("P170 usage: provider token shapes and rough costs are extracted", () => {
  assertEquals(extractTokenUsage("ChatGPT", { usage: { prompt_tokens: 10, completion_tokens: 4 } }), { inputTokens: 10, outputTokens: 4 });
  assertEquals(extractTokenUsage("Gemini", { usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 3 } }), { inputTokens: 8, outputTokens: 3 });
  assertEquals(extractTokenUsage("Claude", { usage: { input_tokens: 6, output_tokens: 2 } }), { inputTokens: 6, outputTokens: 2 });
  assertEquals(estimatedCostUsd("ChatGPT", true), 0.0004);
  assertEquals(estimatedCostUsd("ChatGPT", false), null);
});

Deno.test("P186-b2 logged/requested diagnostic drops search but preserves configured engines", () => {
  assertEquals(diagnosticEngines(configured,true),["ChatGPT","Gemini","Claude"]);
  assertEquals(diagnosticEngines(configured,true,["Google Modo IA","Gemini"]),["Gemini"]);
  assertEquals(diagnosticEngines(["ChatGPT"],true),["ChatGPT"]);
});
