import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import ts from "npm:typescript@5.8.3";
import { z } from "https://esm.sh/zod@3.23.8";
import { ALL_ENGINE_IDS, ANONYMOUS_ENGINE_IDS } from "../simulate-ai/quota.ts";

async function invoke(token: string | null, admin: boolean) {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const js = ts.transpileModule(source.replace(/^import .*;\n/gm, ""), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  let handler: any;
  let calls = 0;
  const createClient = () => ({ auth: { getUser: () => Promise.resolve({ data: { user: token ? { id: "test" } : null }, error: null }) }, rpc: () => Promise.resolve({ data: admin, error: null }) });
  new Function("Deno", "createClient", "corsHeaders", "z", "fetch", "buildPrompt", "buildLunaPlainBody", "buildLunaSearchBody", "runCalibration", js)(
    { serve: (fn: any) => { handler = fn; }, env: { get: (name: string) => name === "SUPABASE_SERVICE_ROLE_KEY" ? "server-secret-test" : "unit-test" } },
    createClient, {}, z, () => { calls++; throw new Error("must_not_call_provider"); }, () => "", () => ({}), () => ({}), () => { calls++; },
  );
  const response = await handler(new Request("https://test.invalid", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ action: "verify" }) }));
  return { status: response.status, calls };
}
Deno.test("anonymous cannot invoke Luna and does not call any provider", async () => { assertEquals(await invoke(null, false), { status: 401, calls: 0 }); });
Deno.test("authenticated non-admin cannot invoke Luna or runner", async () => { assertEquals(await invoke("user-token", false), { status: 403, calls: 0 }); });
Deno.test("customer and anonymous engine lists stay exactly unchanged", () => {
  assertEquals([...ALL_ENGINE_IDS], ["ChatGPT", "Gemini", "Google Modo IA", "Claude"]);
  assertEquals([...ANONYMOUS_ENGINE_IDS], ["ChatGPT", "Gemini", "Google Modo IA"]);
});
Deno.test("internal runner contains no customer write or quota calls", async () => {
  const source = await Deno.readTextFile(new URL("./runner.ts", import.meta.url));
  for (const forbidden of ["simulation_usage", "reserve_simulation_quota", 'from("vitrine_runs")', 'from("vitrine_citations")', 'from("analysis_history")', 'from("audit_reports")']) assertEquals(source.includes(forbidden), false);
});