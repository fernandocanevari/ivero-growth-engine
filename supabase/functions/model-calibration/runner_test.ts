import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { calibrationDay, callCap, identity, runCalibration, runInBatches, buildTasks, MAX_DAILY_CALLS, answer } from "./runner.ts";
import { runChatGpt, buildPrompt } from "../_shared/vitrine-engines.ts";

const QUESTIONS = Array.from({ length: 20 }, (_, i) => ({ id: `q${i + 1}`, question_text: `Pergunta ${i + 1}`, position: i + 1 }));

Deno.test("caps derive from enabled config and active questions, hard maximum 80", () => {
  assertEquals(MAX_DAILY_CALLS, 80);
  assertEquals(callCap({ enabled: true, max_questions: 20 }), 80);
  assertEquals(callCap({ enabled: true, max_questions: 20 }, 3), 12);
  assertEquals(callCap({ enabled: false, max_questions: 20 }), 0);
  assertThrows(() => callCap({ enabled: true, max_questions: 21 }));
  assertThrows(() => callCap({ enabled: true, max_questions: 0 }));
  assertEquals(buildTasks([...QUESTIONS, ...QUESTIONS], 50).length, 80);
});
Deno.test("daily identity uses Brasilia calendar and separates each path/model", () => {
  assertEquals(calibrationDay(new Date("2026-12-21T01:00:00Z")), "2026-12-20");
  assertEquals(identity("2026-12-20", "q", "plain", "gpt-6-luna") === identity("2026-12-20", "q", "search", "gpt-6-luna"), false);
});
Deno.test("batches never run more than 4 calls at once and stop when told", async () => {
  let active = 0, peak = 0, ran = 0;
  await runInBatches(Array.from({ length: 10 }), 10, async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 2)); active--; ran++; });
  assertEquals(peak, 4); assertEquals(ran, 10);
  let started = 0;
  await runInBatches(Array.from({ length: 10 }), 4, async () => { started++; }, () => started < 4);
  assertEquals(started, 4);
});

Deno.test("legacy ChatGPT option keeps its exact request and observer behavior", async () => {
  const original = globalThis.fetch;
  const requests: any[] = [];
  globalThis.fetch = ((_url: any, init: any) => { requests.push(JSON.parse(init.body)); return Promise.resolve(Response.json({ usage: { input_tokens: 100, output_tokens: 50 }, output: [{ content: [{ text: "Uma resposta", annotations: [] }] }] })); }) as typeof fetch;
  Deno.env.set("key_Open_IA", "unit-test-only");
  try {
    const ctx = { pergunta: "Onde comprar um lápis?", pais: "BR", idioma: "pt-BR", regiao: "São Paulo" };
    const old = await runChatGpt(ctx, undefined, { model: "gpt-4o-mini" });
    let observed = false;
    const next = await runChatGpt(ctx, () => { observed = true; }, { model: "gpt-4o-mini" });
    assertEquals(requests[0], { model: "gpt-4o-mini", input: buildPrompt(ctx, "chatgpt"), tools: [{ type: "web_search", user_location: { type: "approximate", country: "BR", city: "São Paulo" } }], max_output_tokens: 1500 });
    assertEquals(requests[1], requests[0]);
    assertEquals({ ...next, duracao_ms: 0 }, { ...old, duracao_ms: 0 });
    assertEquals(observed, true);
  } finally { globalThis.fetch = original; Deno.env.delete("key_Open_IA"); }
});

Deno.test("search answers store ordered normalized cited domains; plain stores none; no brand context is sent", async () => {
  const original = globalThis.fetch;
  const bodies: any[] = [];
  globalThis.fetch = ((_url: any, init: any) => { bodies.push(JSON.parse(init.body)); return Promise.resolve(Response.json({
    usage: { input_tokens: 10, output_tokens: 5, prompt_tokens: 10, completion_tokens: 5 }, choices: [{ message: { content: "Resposta" } }],
    output: [{ type: "web_search_call" }, { type: "message", content: [{ text: "Lojas", annotations: [{ url: "https://www.netshoes.com.br/p/1" }, { url: "https://secure.centauro.com.br/x" }, { url: "https://netshoes.com.br/p/2" }] }] }],
  })); }) as typeof fetch;
  Deno.env.set("key_Open_IA", "unit-test-only");
  try {
    for (const model of ["gpt-4o-mini", "gpt-6-luna"] as const) {
      const search = await answer({ question_id: "q", question_text: "Onde comprar um tênis?", path: "search", model });
      assertEquals(search.cited_domains, ["netshoes.com.br", "centauro.com.br"]);
      assertEquals(search.cited_urls_count, 3);
      const plain = await answer({ question_id: "q", question_text: "Onde comprar um tênis?", path: "plain", model });
      assertEquals(plain.cited_domains, []);
    }
    const searchInputs = bodies.filter((b) => b.input).map((b) => b.input);
    assertEquals(searchInputs.every((i) => i === buildPrompt({ pergunta: "Onde comprar um tênis?", pais: "BR", idioma: "pt-BR" }, "chatgpt")), true);
    assertEquals(bodies.filter((b) => b.tools).every((b) => JSON.stringify(b.tools[0].user_location) === JSON.stringify({ type: "approximate", country: "BR" })), true);
  } finally { globalThis.fetch = original; Deno.env.delete("key_Open_IA"); }
});

type Row = { id: string; run_date: string; question_id: string; path: string; model: string; status: string; attempt_count: number; updated_at: number };
function mockDatabase(opts: { enabled?: boolean; questions?: typeof QUESTIONS; rows?: Row[]; clock?: () => number } = {}) {
  const rows: Row[] = opts.rows ?? [];
  const clock = opts.clock ?? (() => Date.now());
  const writes: string[] = [];
  const config = { enabled: opts.enabled ?? true, max_questions: 20 };
  const db: any = {
    rpc(name: string, a: any) {
      writes.push(name);
      const total = rows.filter((r) => r.run_date === a.p_run_date).reduce((s, r) => s + r.attempt_count, 0);
      const existing = rows.find((r) => r.run_date === a.p_run_date && r.question_id === a.p_question_id && r.path === a.p_path && r.model === a.p_model);
      if (existing && (existing.status !== "running" || clock() - existing.updated_at < 10 * 60_000)) return Promise.resolve({ data: { state: "skipped" }, error: null });
      if (total >= 80) return Promise.resolve({ data: { state: "capped" }, error: null });
      if (existing) { existing.status = "running"; existing.attempt_count++; existing.updated_at = clock(); return Promise.resolve({ data: { state: "claimed", id: existing.id }, error: null }); }
      const row = { id: identity(a.p_run_date, a.p_question_id, a.p_path, a.p_model), run_date: a.p_run_date, question_id: a.p_question_id, path: a.p_path, model: a.p_model, status: "running", attempt_count: 1, updated_at: clock() };
      rows.push(row);
      return Promise.resolve({ data: { state: "claimed", id: row.id }, error: null });
    },
    from(table: string) {
      let op = "read", value: any, id: string | null = null;
      const q: any = {
        select: () => q, order: () => q, limit: () => q,
        eq: (col: string, v: any) => { if (col === "id") id = v; return q; },
        update: (v: any) => { op = "update"; value = v; writes.push(table); return q; },
        single: () => Promise.resolve(resolve()),
        then: (cb: any) => Promise.resolve(resolve()).then(cb),
      };
      function resolve() {
        if (op === "update") { const r = rows.find((x) => x.id === id)!; Object.assign(r, value, { updated_at: clock() }); return { error: null }; }
        if (table === "model_calibration_config") return { data: config, error: null };
        if (table === "model_calibration_questions") return { data: opts.questions ?? QUESTIONS, error: null };
        return { data: rows, error: null };
      }
      return q;
    },
  };
  return { db, rows, writes };
}
const DAY = new Date("2026-12-20T18:00:00Z");
const ok = () => Promise.resolve({ status: "ok", answer_text: "x" });

Deno.test("full run makes 80 claimed calls once; second run the same day calls nothing", async () => {
  const { db, writes } = mockDatabase();
  let calls = 0;
  const first = await runCalibration(db, DAY, { call: () => { calls++; return ok(); } });
  assertEquals(first, { enabled: true, run_date: "2026-12-20", done: 80, skipped: 0, remaining: 0, cap: 80, capped: false, save_errors: 0 });
  const second = await runCalibration(db, DAY, { call: () => { calls++; return ok(); } });
  assertEquals([second.done, second.skipped, second.remaining], [0, 80, 0]);
  assertEquals(calls, 80);
  assertEquals([...new Set(writes)].sort(), ["claim_model_calibration_run", "model_calibration_runs"]);
});

Deno.test("time budget stops early, reports remaining, and a later call resumes only what is missing", async () => {
  const { db } = mockDatabase();
  let calls = 0;
  const partial = await runCalibration(db, DAY, { timeBudgetMs: 0, call: () => { calls++; return ok(); } });
  assertEquals([partial.done, partial.remaining], [0, 80]);
  let now = 0;
  const { db: db2, rows } = mockDatabase({ clock: () => now });
  const slice = QUESTIONS.slice(0, 2);
  await runCalibration(mockDatabase({ questions: slice, rows, clock: () => now }).db, DAY, { call: () => { calls++; return ok(); } });
  const resumed = await runCalibration(db2, DAY, { call: () => { calls++; return ok(); } });
  assertEquals([resumed.done, resumed.skipped, resumed.remaining], [72, 8, 0]);
  assertEquals(calls, 80);
});

Deno.test("stale running rows older than 10 minutes are retried; fresh ones are left alone", async () => {
  let now = 0;
  const day = "2026-12-20";
  const stale = (q: string, t: number): Row => ({ id: identity(day, q, "plain", "gpt-6-luna"), run_date: day, question_id: q, path: "plain", model: "gpt-6-luna", status: "running", attempt_count: 1, updated_at: t });
  const rows = [stale("q1", 0), stale("q2", 9 * 60_000)];
  now = 11 * 60_000;
  const { db } = mockDatabase({ questions: QUESTIONS.slice(0, 2), rows, clock: () => now });
  const retried: string[] = [];
  const result = await runCalibration(db, DAY, { call: (t) => { retried.push(`${t.question_id}:${t.path}:${t.model}`); return ok(); } });
  assertEquals(retried.includes("q1:plain:gpt-6-luna"), true);
  assertEquals(retried.includes("q2:plain:gpt-6-luna"), false);
  assertEquals(result.remaining, 1);
  assertEquals(rows.find((r) => r.question_id === "q1" && r.path === "plain" && r.model === "gpt-6-luna")!.attempt_count, 2);
});

Deno.test("retries never push the day past 80 paid calls", async () => {
  const day = "2026-12-20";
  const rows: Row[] = QUESTIONS.flatMap((q) => ["plain", "search"].flatMap((path) => ["gpt-4o-mini", "gpt-6-luna"].map((model) => ({ id: identity(day, q.id, path, model), run_date: day, question_id: q.id, path, model, status: "running", attempt_count: 1, updated_at: 0 }))));
  const { db } = mockDatabase({ rows, clock: () => 60 * 60_000 });
  let calls = 0;
  const result = await runCalibration(db, DAY, { call: () => { calls++; return ok(); } });
  assertEquals(calls, 0); assertEquals(result.capped, true); assertEquals(result.remaining, 80);
});

Deno.test("disabled calibration makes no provider calls or writes", async () => {
  const { db, writes } = mockDatabase({ enabled: false });
  assertEquals(await runCalibration(db, DAY, { call: () => { throw new Error("no"); } }), { enabled: false, done: 0, skipped: 0, remaining: 0, cap: 0 });
  assertEquals(writes.length, 0);
});

Deno.test("one failed provider call is stored without stopping the others", async () => {
  const { db, rows } = mockDatabase({ questions: QUESTIONS.slice(0, 1) });
  let n = 0;
  await runCalibration(db, DAY, { call: () => { n++; if (n === 1) throw new Error("failure"); return ok(); } });
  assertEquals(n, 4);
  assertEquals(rows.filter((r) => r.status === "error").length, 1);
  assertEquals(rows.filter((r) => r.status === "ok").length, 3);
});
