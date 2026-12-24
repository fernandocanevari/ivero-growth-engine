import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { runDiagnosticModelTest, testInputSchema } from "./runner.ts";

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

type Dependencies = {
  clientFactory?: any;
  env?: (name: string) => string | undefined;
  runTest?: typeof runDiagnosticModelTest;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

export function createDiagnosticModelTestHandler(dependencies: Dependencies = {}) {
  const clientFactory = dependencies.clientFactory ?? createClient;
  const env = dependencies.env ?? ((name: string) => Deno.env.get(name));
  const runTest = dependencies.runTest ?? runDiagnosticModelTest;

  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "login_required" }, 401);

    const supabaseUrl = env("SUPABASE_URL");
    const anonKey = env("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) return json({ error: "server_config_missing" }, 503);
    const caller = clientFactory(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const token = authorization.slice("Bearer ".length);
    const { data: auth, error: authError } = await caller.auth.getClaims(token);
    const userId = auth?.claims?.sub;
    if (authError || !userId) return json({ error: "login_required" }, 401);
    const { data: admin, error: roleError } = await caller.rpc("has_role", {
      _user_id: userId, _role: "admin",
    });
    if (roleError || admin !== true) return json({ error: "admin_required" }, 403);

    const parsed = testInputSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return json({ error: "invalid_body", fields: parsed.error.flatten().fieldErrors }, 400);
    }
    const firecrawlKey = env("FIRECRAWL_API_KEY");
    if (!firecrawlKey) return json({ error: "firecrawl_key_missing" }, 503);
    const apiKey = env("key_Open_IA");
    if (!apiKey) return json({ error: "provider_key_missing" }, 503);
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) return json({ error: "server_key_missing" }, 503);

    try {
      const db = clientFactory(supabaseUrl, serviceKey);
      return json(await runTest({
        db, apiKey, firecrawlKey, input: parsed.data,
        fetchImpl: dependencies.fetchImpl,
        now: dependencies.now,
      }));
    } catch {
      return json({ error: "diagnostic_test_failed" }, 500);
    }
  };
}
