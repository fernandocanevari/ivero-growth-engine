import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "https://esm.sh/zod@3.23.8";
import { buildPrompt } from "../_shared/vitrine-engines.ts";
import { buildLunaPlainBody, buildLunaSearchBody } from "../_shared/chatgpt-luna.ts";
import { runCalibration } from "./runner.ts";

const schema = z.object({ action: z.enum(["verify", "run"]) }).strict();
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "login_required" }, 401);
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const isServer = !!serviceKey && authorization === `Bearer ${serviceKey}`;
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
  });
  if (!isServer) {
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) return json({ error: "login_required" }, 401);
    const { data: admin, error: roleError } = await client.rpc("has_role", { _user_id: auth.user.id, _role: "admin" });
    if (roleError || admin !== true) return json({ error: "admin_required" }, 403);
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "invalid_body" }, 400);
  const key = Deno.env.get("key_Open_IA");
  if (!key) return json({ error: "provider_key_missing" }, 503);
  if (parsed.data.action === "run") {
    if (!serviceKey) return json({ error: "server_key_missing" }, 503);
    try {
      const db = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
      return json(await runCalibration(db));
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "calibration_failed" }, 500);
    }
  }
  const plain = buildLunaPlainBody("Qual é a capital do Brasil?");
  const search = buildLunaSearchBody(buildPrompt({ pergunta: "Onde comprar um lápis com bom preço?", pais: "BR", idioma: "pt-BR" }, "chatgpt"));
  const results = [];
  // Exactly two fixed minimal calls; no arbitrary prompts or customer writes.
  for (const [path, endpoint, request] of [
    ["plain", "chat/completions", plain], ["search", "responses", search],
  ] as const) {
    const start = Date.now();
    try {
      const response = await fetch(`https://api.openai.com/v1/${endpoint}`, {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(request), signal: AbortSignal.timeout(45000),
      });
      const data = await response.json();
      results.push({ path, request, http_status: response.status, usage: data.usage ?? null, search_calls: (data.output ?? []).filter((item: any) => item.type === "web_search_call").length,
        error: data.error ?? null, answer: data.choices?.[0]?.message?.content ?? data.output?.filter((item: any) => item.type === "message").flatMap((item: any) => item.content ?? []).filter((item: any) => item.type === "output_text").map((item: any) => item.text).join("\n") ?? null,
        duration_ms: Date.now() - start });
    } catch {
      results.push({ path, request, error: "provider_request_failed", duration_ms: Date.now() - start });
    }
  }
  return json({ results });
});