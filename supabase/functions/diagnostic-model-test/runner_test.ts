import { assert, assertAlmostEquals, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  SITE_EVALUATION_SYSTEM_PROMPT, testInputSchema, siteUserMessage, estimatedInputTokens, DAILY_CAP_USD, PILLARS, callCost, diagnosticDay,
  extractJsonFromContent, overallScore, pillarScores, pillarsComplete,
  runDiagnosticModelTest, worstCaseCost,
} from "./runner.ts";

const BRAND = "Uniodonto Centro Oeste Paulista" as const;
const SITE = {
  status: "ok" as const, rule: "home_plus_internal" as const, rule_version: "home-first-v1" as const,
  cached: false, read_at: "2026-12-22T12:00:00Z", home_words: 10, total_words: 20,
  credits_estimated: 3, content_hash: "test-hash",
  pages: [
    { url: "https://www.uniodontocop.com.br", kind: "home" as const, words: 10, markdown: "Texto da home para avaliar." },
    { url: "https://www.uniodontocop.com.br/sobre", kind: "internal" as const, words: 10, markdown: "Texto interno para avaliar." },
    { url: "https://www.uniodontocop.com.br/contato", kind: "internal" as const, words: 0, markdown: "", error: "http_500" },
  ],
};
const MESSAGE = siteUserMessage("https://www.uniodontocop.com.br", SITE);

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
    db, apiKey: "unit-test", firecrawlKey: "mock", input: { siteKey: "uniodonto", runs },
    readSiteImpl: async () => SITE,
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

Deno.test("mini keeps the exact generation parameters with the candidate site messages", async () => {
  const { requests } = await runWithResponses([providerResponse(payload()), providerResponse(payload())]);
  assertEquals(requests[0], {
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: SITE_EVALUATION_SYSTEM_PROMPT },
      { role: "user", content: MESSAGE },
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
  assertAlmostEquals(worstCaseCost("gpt-4o-mini", MESSAGE), callCost("gpt-4o-mini", estimatedInputTokens(MESSAGE), 2000), 1e-12);
  assertAlmostEquals(worstCaseCost("gpt-6-luna", MESSAGE), callCost("gpt-6-luna", estimatedInputTokens(MESSAGE), 4000), 1e-12);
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

Deno.test("strict schema accepts only fixed site keys and integer runs 1..3", () => {
  for (const siteKey of ["uniodonto", "sadia"]) for (const runs of [1, 2, 3]) assert(testInputSchema.safeParse({ siteKey, runs }).success);
  for (const input of [{siteKey:"other",runs:1}, {siteKey:"https://sadia.com.br",runs:1}, {siteKey:"sadia",runs:0}, {siteKey:"sadia",runs:4}, {siteKey:"sadia",runs:1.5}, {siteKey:"sadia",runs:"3"}, {siteKey:"sadia",runs:1,url:"https://evil.com"}, {brandName:BRAND,runs:1}]) assertEquals(testInputSchema.safeParse(input).success, false);
});

Deno.test("site is read once and all model messages share every text page without a brand-name field", async () => {
  let reads = 0;
  const requests: any[] = [];
  const db = dbMock();
  const result = await runDiagnosticModelTest({ db, apiKey:"mock", firecrawlKey:"mock", input:{siteKey:"uniodonto",runs:3},
    readSiteImpl: async (url, options) => { reads++; assertEquals(url,"https://www.uniodontocop.com.br/"); assertEquals(options?.database as unknown,db as unknown); assertEquals(options?.firecrawlKey,"mock"); return SITE; },
    fetchImpl: async (_url, init) => { requests.push(JSON.parse(String(init?.body))); return providerResponse(payload()); },
  });
  assertEquals(reads,1); assertEquals(requests.length,6);
  for (const request of requests) {
    assertEquals(request.messages,requests[0].messages);
    assertEquals(JSON.stringify(request.messages).includes(BRAND),false);
    assert(request.messages[1].content.includes(SITE.pages[0].markdown));
    assert(request.messages[1].content.includes(SITE.pages[1].markdown));
    assert(request.messages[1].content.includes("Páginas sem texto: https://www.uniodontocop.com.br/contato (http_500)"));
  }
  assertEquals(result.site.site_key,"uniodonto");
  const row = db.inserted[0];
  assertEquals([row.site_key,row.site_origin,row.site_read_status,row.site_read_rule,row.site_pages_read,row.site_home_words,row.site_total_words,row.site_content_hash,row.site_credits_estimated,row.site_cached],
    ["uniodonto","https://www.uniodontocop.com.br","ok","home_plus_internal",2,10,20,"test-hash",3,false]);
});

Deno.test("every non-ok site status makes zero model calls and saves zero test rows", async () => {
  for (const status of ["insufficient","inaccessible","busy","invalid_url"] as const) {
    const db = dbMock(); let calls = 0;
    const result = await runDiagnosticModelTest({ db, apiKey:"mock",firecrawlKey:"mock",input:{siteKey:"sadia",runs:3},
      readSiteImpl:async()=>({...SITE,status}), fetchImpl:async()=>{calls++;throw new Error("forbidden");} });
    assertEquals(calls,0);assertEquals(db.inserted.length,0);assertEquals(result.results,[]);assertEquals(result.site.status,status);
  }
});

Deno.test("cap uses real prompt character estimate, not a fixed 2000-token estimate", async () => {
  const longSite = {...SITE,pages:[{...SITE.pages[0],markdown:"x".repeat(150000)}]};
  const message = siteUserMessage("https://www.uniodontocop.com.br",longSite);
  assertEquals(estimatedInputTokens(message),Math.ceil((SITE_EVALUATION_SYSTEM_PROMPT.length+message.length)/3));
  const db = dbMock(0.095);let calls = 0;
  const result = await runDiagnosticModelTest({db,apiKey:"mock",firecrawlKey:"mock",input:{siteKey:"uniodonto",runs:3},
    readSiteImpl:async()=>longSite,fetchImpl:async()=>{calls++;throw new Error("forbidden");}});
  assertEquals(calls,0);assertEquals(result.skipped_cap.length,6);assertEquals(db.reads(),1);
});
