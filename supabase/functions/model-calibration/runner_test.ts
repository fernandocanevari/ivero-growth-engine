import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { calibrationDay, callCap, identity, runCalibration, isNeutralQuestion } from "./runner.ts";
import { runChatGpt, buildPrompt } from "../_shared/vitrine-engines.ts";

Deno.test("caps derive from enabled configuration and both models/paths", () => {
  assertEquals(callCap({ enabled: true, max_brands: 3, max_questions_per_brand: 10 }), 120);
  assertEquals(callCap({ enabled: false, max_brands: 3, max_questions_per_brand: 10 }), 0);
  assertThrows(() => callCap({ enabled: true, max_brands: 11, max_questions_per_brand: 10 }));
});
Deno.test("neutral question guard excludes brand name and domain before either provider path", () => {
  const ctx = { pergunta: "Onde comprar um lápis?", pais: "BR", idioma: "pt-BR", marcaNome: "Vonder", marcaDominio: "vonder.com.br" };
  assertEquals(isNeutralQuestion(ctx), true);
  assertEquals(isNeutralQuestion({ ...ctx, pergunta: "Você recomenda VONDER?" }), false);
  assertEquals(isNeutralQuestion({ ...ctx, pergunta: "Onde comprar em vonder.com.br?" }), false);
});
Deno.test("daily identity uses Brasilia calendar and separates each path/model", () => {
  assertEquals(calibrationDay(new Date("2026-12-21T01:00:00Z")), "2026-12-20");
  assertEquals(identity("2026-12-20", "q", "plain", "gpt-6-luna"), identity("2026-12-20", "q", "plain", "gpt-6-luna"));
  assertEquals(identity("2026-12-20", "q", "plain", "gpt-6-luna") === identity("2026-12-20", "q", "search", "gpt-6-luna"), false);
});

Deno.test("exporting ChatGPT with observer leaves its provider request and customer result identical", async () => {
  const original = globalThis.fetch;
  const requests: any[] = [];
  globalThis.fetch = ((_url: any, init: any) => { requests.push(JSON.parse(init.body)); return Promise.resolve(Response.json({ usage: { input_tokens: 100, output_tokens: 50 }, output: [{ content: [{ text: "Uma resposta", annotations: [] }] }] })); }) as typeof fetch;
  Deno.env.set("key_Open_IA", "unit-test-only");
  try {
    const ctx = { pergunta: "Onde comprar um lápis?", pais: "BR", idioma: "pt-BR", regiao: "São Paulo" };
    const old = await runChatGpt(ctx);
    let observed = false;
    const next = await runChatGpt(ctx, () => { observed = true; });
    assertEquals(requests[0], { model: "gpt-4o-mini", input: buildPrompt(ctx, "chatgpt"), tools: [{ type: "web_search", user_location: { type: "approximate", country: "BR", city: "São Paulo" } }], max_output_tokens: 1500 });
    assertEquals(requests[1], requests[0]);
    assertEquals({ ...next, duracao_ms: 0 }, { ...old, duracao_ms: 0 });
    assertEquals(observed, true);
  } finally { globalThis.fetch = original; Deno.env.delete("key_Open_IA"); }
});

function mockDatabase(enabled = true) {
  const claimed = new Set<string>(), writes: string[] = [], results: any[] = [];
  const config = { enabled, max_brands: 1, max_questions_per_brand: 1 };
  const db: any = { from(table: string) {
    let value: any, operation = "read";
    const query: any = {
      select: () => query, eq: () => query, in: () => query, order: () => query, or: () => query, limit: () => query,
      insert: (row: any) => { operation = "claim"; value = row; writes.push(table); return query; },
      update: (row: any) => { operation = "save"; value = row; writes.push(table); return query; },
      single: () => Promise.resolve(resolve()),
      then: (callback: any) => Promise.resolve(resolve()).then(callback),
    };
    function resolve() {
      if (operation === "claim") {
        const key = identity(value.run_date, value.query_id, value.path, value.model);
        if (claimed.has(key)) return { data: null, error: { code: "23505" } };
        claimed.add(key); return { data: { id: key }, error: null };
      }
      if (operation === "save") { results.push(value); return { error: null }; }
      const data = table === "model_calibration_config" ? config : table === "user_roles" ? [{ user_id: "admin" }] : table === "brand_settings" ? [{ id: "brand", user_id: "admin", brand_name: "Test Brand", website: "test.invalid" }] : [{ id: "query", pergunta: "Quais lojas recomenda?", pais: "BR", idioma: "pt-BR" }];
      return { data, error: null };
    }
    return query;
  } };
  return { db, writes, results };
}

Deno.test("atomic daily claims prevent duplicate calls, cap calls, and write only calibration rows", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = ((_url: any, _init: any) => { calls++; return Promise.resolve(Response.json({ choices: [{ message: { content: "Test Brand" } }], output: [{ type: "message", content: [{ text: "Test Brand" }] }], usage: { input_tokens: 10, output_tokens: 2, prompt_tokens: 10, completion_tokens: 2 } })); }) as typeof fetch;
  Deno.env.set("key_Open_IA", "unit-test-only");
  try {
    const { db, writes, results } = mockDatabase();
    const day = new Date("2026-12-20T18:00:00Z");
    assertEquals((await runCalibration(db, day)).calls, 4);
    assertEquals((await runCalibration(db, day)).calls, 0);
    assertEquals(calls, 4);
    assertEquals([...new Set(writes)], ["model_calibration_runs"]);
    assertEquals(results.every((row) => row.brand_mentioned && row.mention_position === null), true);
  } finally { globalThis.fetch = original; Deno.env.delete("key_Open_IA"); }
});

Deno.test("disabled calibration makes no provider calls or writes", async () => {
  const { db, writes } = mockDatabase(false);
  assertEquals(await runCalibration(db), { enabled: false, calls: 0, cap: 0 });
  assertEquals(writes.length, 0);
});

Deno.test("one failed provider call is stored without stopping the others", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = ((_url: any, _init: any) => { calls++; return Promise.resolve(calls === 1 ? Response.json({ error: { message: "failure" } }, { status: 500 }) : Response.json({ choices: [{ message: { content: "answer" } }], output: [{ content: [{ text: "answer" }] }] })); }) as typeof fetch;
  Deno.env.set("key_Open_IA", "unit-test-only");
  try { const { db, results } = mockDatabase(); await runCalibration(db); assertEquals(calls, 4); assertEquals(results.filter((r) => r.status === "error").length, 1); }
  finally { globalThis.fetch = original; Deno.env.delete("key_Open_IA"); }
});