import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createDiagnosticModelTestHandler } from "./handler.ts";

function setup(admin: boolean, firecrawl = true) {
  let runs = 0;
  let receivedInput: unknown = null;
  const caller = {
    auth: { getClaims: () => Promise.resolve({ data: { claims: { sub: "user-1" } }, error: null }) },
    rpc: () => Promise.resolve({ data: admin, error: null }),
  };
  const handler = createDiagnosticModelTestHandler({
    clientFactory: (_url: string, key: string) => key === "anon-test" ? caller : { private: true },
    env: (name) => ({
      SUPABASE_URL: "https://test.invalid", SUPABASE_ANON_KEY: "anon-test",
      SUPABASE_SERVICE_ROLE_KEY: "service-test", key_Open_IA: "provider-test",
      FIRECRAWL_API_KEY: firecrawl ? "firecrawl-test" : undefined,
    } as Record<string, string | undefined>)[name],
    runTest: (options) => {
      runs++;
      receivedInput = options.input;
      return Promise.resolve({ site: { site_key: "uniodonto", origin: "https://www.uniodontocop.com.br", status: "ok", rule: "home_only", rule_version: "home-first-v1", cached: false, read_at: "2026-12-22T12:00:00Z", home_words: 300, total_words: 300, credits_estimated: 1, content_hash: "mock", pages: [] }, results: [], skipped_cap: [], total_cost_usd: 0, daily_cost_usd: 0 });
    },
  });
  return { handler, calls: () => runs, input: () => receivedInput };
}

function request(body: unknown, token: string | null = "user-token") {
  return new Request("https://test.invalid", {
    method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body),
  });
}

const validBody = { siteKey: "uniodonto", runs: 3 };

Deno.test("anonymous and authenticated non-admin callers are rejected before the runner", async () => {
  const anonymous = setup(false);
  assertEquals((await anonymous.handler(request(validBody, null))).status, 401);
  assertEquals(anonymous.calls(), 0);
  const nonAdmin = setup(false);
  const response = await nonAdmin.handler(request(validBody));
  assertEquals(response.status, 403);
  assertEquals(await response.json(), { error: "admin_required" });
  assertEquals(nonAdmin.calls(), 0);
});

Deno.test("an admin reaches the isolated runner with the validated input", async () => {
  const admin = setup(true);
  const response = await admin.handler(request(validBody));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).results, []);
  assertEquals(admin.calls(), 1);
  assertEquals(admin.input(), validBody);
});

Deno.test("a site outside the constant allow-list returns 400 without a provider call", async () => {
  const admin = setup(true);
  const response = await admin.handler(request({ ...validBody, siteKey: "other" }));
  assertEquals(response.status, 400);
  assertEquals((await response.json()).error, "invalid_body");
  assertEquals(admin.calls(), 0);
});

Deno.test("runs outside integer 1 through 3 return 400 without a provider call", async () => {
  const admin = setup(true);
  for (const runs of [0, 4, 1.5, "3", null]) {
    const response = await admin.handler(request({ ...validBody, runs }));
    assertEquals(response.status, 400);
  }
  assertEquals(admin.calls(), 0);
});

Deno.test("missing FIRECRAWL_API_KEY returns 503 and never calls runner", async () => {
  const admin = setup(true,false);
  const response = await admin.handler(request(validBody));
  assertEquals(response.status,503);assertEquals(await response.json(),{error:"firecrawl_key_missing"});assertEquals(admin.calls(),0);
});
