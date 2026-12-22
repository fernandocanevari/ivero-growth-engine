import { assert, assertAlmostEquals, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  DIAGNOSTICO_SYSTEM_PROMPT, DAILY_CAP_USD, PILLARS, callCost, diagnosticDay,
  extractJsonFromContent, overallScore, pillarScores, pillarsComplete,
  runDiagnosticModelTest, worstCaseCost,
} from "./runner.ts";

const BRAND = "Uniodonto Centro Oeste Paulista" as const;

function payload(score = 80) {
  return Object.fromEntries(PILLARS.map((pillar, index) => [pillar, {
    score: score + index,
    justificativa: "Teste",
    criterios: [1, 2, 3].map((n) => ({ nome: `c${n}`, score, peso: 30, justificativa: "Teste" })),
  }]));
}

function providerResponse(content: unknown, input = 1000, output = 500, reasoning?: number) {
  return new Response(JSON.stringify({
    choices: [{ finish_reason: "stop", message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
    usage: {
      prompt_tokens: input, completion_tokens: output,
      ...(reasoning === undefined ? {} : { completion_tokens_details: { reasoning_tokens: reasoning } }),
    },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function dbMock(initialCost = 0) {
  const rows: any[] = initialCost ? [{ cost_usd: initialCost }] : [];
  const inserted: any[] = [];
  let reads = 0;
  return {
    rows, inserted, reads: () => reads,
    from(table: string) {
      assertEquals(table, "diagnostic_model_test_runs");
      return {
        select: () => ({ eq: () => {
          reads++;
          return Promise.resolve({ data: rows.map((row) => ({ cost_usd: row.cost_usd })), error: null });
        } }),
        insert: (row: any) => {
          inserted.push(row);
          rows.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
  };
}

async function runWithResponses(responses: Response[], initialCost = 0, runs = 1) {
  const requests: any[] = [];
  const db = dbMock(initialCost);
  const result = await runDiagnosticModelTest({
    db, apiKey: "unit-test", input: { brandName: BRAND, runs },
    fetchImpl: (_url, init) => {
      requests.push(JSON.parse(String(init?.body)));
      const response = responses[requests.length - 1];
      if (!response) throw new Error("unexpected_provider_call");
      return Promise.resolve(response);
    },
    now: () => new Date("2026-12-22T12:00:00Z"),
  });
  return { result, requests, db };
}

Deno.test("legacy request body exactly matches the production Diagnostico ChatGPT call", async () => {
  const { requests } = await runWithResponses([providerResponse(payload()), providerResponse(payload())]);
  assertEquals(requests[0], {
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: `${DIAGNOSTICO_SYSTEM_PROMPT}\n\nMarca a ser avaliada: "${BRAND}".` },
      { role: "user", content: `Avalie a marca "${BRAND}" com base nas informações públicas disponíveis sobre seu site e presença digital.` },
    ],
    max_tokens: 2000, temperature: 0, seed: 42,
  });
});

Deno.test("Luna request uses its reasoning budget and omits temperature and seed", async () => {
  const { requests } = await runWithResponses([providerResponse(payload()), providerResponse(payload())]);
  assertEquals(requests[1], {
    model: "gpt-6-luna",
    messages: requests[0].messages,
    max_completion_tokens: 4000, reasoning_effort: "low",
  });
  assertEquals("temperature" in requests[1], false);
  assertEquals("seed" in requests[1], false);
  assertEquals("max_tokens" in requests[1], false);
});

Deno.test("JSON parser accepts fences and surrounding text but rejects truncated JSON", () => {
  const expected = payload();
  const json = JSON.stringify(expected);
  assertEquals(extractJsonFromContent(`\`\`\`json\n${json}\n\`\`\``), expected);
  assertEquals(extractJsonFromContent(`Antes\n${json}\nDepois`), expected);
  assertEquals(extractJsonFromContent('{"clareza":{"score":80'), null);
  assertEquals(extractJsonFromContent(""), null);
});

Deno.test("pillar completeness requires five scores and exactly three criteria each; overall rounds the available mean", () => {
  const valid = payload(10);
  const scores = pillarScores(valid);
  assertEquals(pillarsComplete(valid), true);
  assertEquals(scores, { clareza: 10, autoridade: 11, posicionamento: 12, conversao: 13, relevancia: 14 });
  assertEquals(overallScore(scores), 12);
  const missingCriterion = payload();
  missingCriterion.clareza.criterios.pop();
  assertEquals(pillarsComplete(missingCriterion), false);
  const missingScore: any = payload();
  delete missingScore.autoridade.score;
  assertEquals(pillarsComplete(missingScore), false);
  assertEquals(overallScore(pillarScores(missingScore)), 82);
});

Deno.test("truncated provider JSON is recorded as an error with json_parsed false", async () => {
  const { result, db } = await runWithResponses([
    providerResponse('{"clareza":{"score":80'), providerResponse(payload()),
  ]);
  assertEquals(result.results[0].status, "error");
  assertEquals(result.results[0].json_parsed, false);
  assertEquals(result.results[0].pillars_complete, false);
  assertEquals(result.results[0].error_message, "json_invalido");
  assertEquals(db.inserted.length, 2);
});

Deno.test("cost formulas and worst-case reservations use the approved model prices", () => {
  assertAlmostEquals(callCost("gpt-4o-mini", 1000, 500), 0.00045, 1e-12);
  assertAlmostEquals(callCost("gpt-6-luna", 1000, 1000), 0.0006, 1e-12);
  assertAlmostEquals(worstCaseCost("gpt-4o-mini"), 0.0015, 1e-12);
  assertAlmostEquals(worstCaseCost("gpt-6-luna"), 0.0022, 1e-12);
  assertEquals(DAILY_CAP_USD, 0.10);
});

Deno.test("daily cap stops the next call and marks every remaining plan item skipped_cap", async () => {
  const { result, requests, db } = await runWithResponses([
    providerResponse(payload(), 2000, 2000),
  ], 0.098, 3);
  assertEquals(requests.length, 1);
  assertEquals(result.results.map((row) => row.status), ["ok", ...Array(5).fill("skipped_cap")]);
  assertEquals(result.skipped_cap.length, 5);
  assertEquals(result.skipped_cap[0], { model: "gpt-6-luna", run_index: 1 });
  assertEquals(result.skipped_cap[4], { model: "gpt-6-luna", run_index: 3 });
  assertEquals(result.results[1].error_message, "daily_cap_reached");
  assertEquals(result.results[1].cost_usd, 0);
  assertEquals(db.inserted.length, 6);
});

Deno.test("Luna usage retains reasoning tokens, raw text, scores, and computed cost", async () => {
  const { result } = await runWithResponses([
    providerResponse(payload()), providerResponse(payload(70), 1000, 1000, 400),
  ]);
  const luna = result.results[1];
  assertEquals(luna.status, "ok");
  assertEquals(luna.reasoning_tokens, 400);
  assertEquals(luna.raw_content, JSON.stringify(payload(70)));
  assertEquals(luna.overall_score, 72);
  assertAlmostEquals(luna.cost_usd, 0.0006, 1e-12);
  assert(luna.duration_ms >= 0);
});

Deno.test("spending day follows the Sao Paulo calendar", () => {
  assertEquals(diagnosticDay(new Date("2026-12-22T02:59:59Z")), "2026-12-21");
  assertEquals(diagnosticDay(new Date("2026-12-22T03:00:00Z")), "2026-12-22");
});

Deno.test("duplicated system prompt stays byte-identical to simulate-ai", async () => {
  const production = await Deno.readTextFile(new URL("../simulate-ai/index.ts", import.meta.url));
  assert(production.includes(`const DIAGNOSTICO_SYSTEM_PROMPT = \`${DIAGNOSTICO_SYSTEM_PROMPT}\`;`));
});
