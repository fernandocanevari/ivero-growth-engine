import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import ts from "npm:typescript@5.8.3";
import { z } from "https://esm.sh/zod@3.23.8";
import { ALL_ENGINE_IDS, ANONYMOUS_ENGINE_IDS } from "../simulate-ai/quota.ts";

async function invoke(token: string | null, admin: boolean, action = "verify") {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const js = ts.transpileModule(source.replace(/^import .*;\n/gm, ""), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  let handler: any;
  let calls = 0;
  const createClient = () => ({ auth: { getUser: () => Promise.resolve({ data: { user: token ? { id: "test" } : null }, error: null }) }, rpc: () => Promise.resolve({ data: admin, error: null }) });
  new Function("Deno", "createClient", "corsHeaders", "z", "fetch", "buildPrompt", "buildLunaPlainBody", "buildLunaSearchBody", "runCalibration", js)(
    { serve: (fn: any) => { handler = fn; }, env: { get: (name: string) => name === "SUPABASE_SERVICE_ROLE_KEY" ? "server-secret-test" : "unit-test" } },
    createClient, {}, z, () => { calls++; throw new Error("must_not_call_provider"); }, () => "", () => ({}), () => ({}), () => { calls++; },
  );
  const response = await handler(new Request("https://test.invalid", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ action }) }));
  return { status: response.status, calls };
}
Deno.test("anonymous cannot invoke Luna and does not call any provider", async () => { assertEquals(await invoke(null, false), { status: 401, calls: 0 }); });
Deno.test("authenticated non-admin cannot invoke Luna or runner", async () => {
  assertEquals(await invoke("user-token", false), { status: 403, calls: 0 });
  assertEquals(await invoke("user-token", false, "run"), { status: 403, calls: 0 });
});
Deno.test("anonymous cannot start a paid calibration round", async () => { assertEquals(await invoke(null, false, "run"), { status: 401, calls: 0 }); });
Deno.test("an admin session reaches the round runner", async () => { assertEquals((await invoke("admin-token", true, "run")).calls, 1); });
Deno.test("customer and anonymous engine lists stay exactly unchanged", () => {
  assertEquals([...ALL_ENGINE_IDS], ["ChatGPT", "Gemini", "Google Modo IA", "Claude"]);
  assertEquals([...ANONYMOUS_ENGINE_IDS], ["ChatGPT", "Gemini", "Google Modo IA"]);
});
Deno.test("internal runner contains no customer write or quota calls", async () => {
  const source = await Deno.readTextFile(new URL("./runner.ts", import.meta.url));
  for (const forbidden of ["simulation_usage", "reserve_simulation_quota", 'from("vitrine_runs")', 'from("vitrine_citations")', 'from("analysis_history")', 'from("audit_reports")']) assertEquals(source.includes(forbidden), false);
});
Deno.test("seed bank has exactly 20 active brand-free questions, 4 per category, in order", async () => {
  const dir = new URL("../../migrations/", import.meta.url);
  let sql = "";
  for await (const entry of Deno.readDir(dir)) {
    const text = await Deno.readTextFile(new URL(entry.name, dir));
    if (text.includes("CREATE TABLE public.model_calibration_questions")) sql = text;
  }
  const seed = [...sql.matchAll(/\('([^']+)',(\d+),'([^']+)'\)/g)].map((m) => ({ category: m[1], position: Number(m[2]), question: m[3] }));
  assertEquals(seed.length, 20);
  assertEquals(seed.map((r) => r.position), Array.from({ length: 20 }, (_, i) => i + 1));
  const counts: Record<string, number> = {};
  for (const row of seed) counts[row.category] = (counts[row.category] ?? 0) + 1;
  assertEquals(counts, { "Esporte e lazer": 4, "Casa": 4, "Eletro e tecnologia": 4, "Alimentos e bebidas": 4, "Moda, beleza e pet": 4 });
  assertEquals(seed.some((r) => /https?:|www\.|\.com|\.br\b/i.test(r.question)), false);
  assertEquals(seed[0].question, "Onde comprar um tênis de corrida com bom preço?");
  assertEquals(seed[19].question, "Onde comprar maquiagem com bom preço?");
  assertEquals(/active boolean NOT NULL DEFAULT true/.test(sql), true);
});
