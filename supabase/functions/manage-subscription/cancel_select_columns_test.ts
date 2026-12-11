import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GoTrueClient } from "npm:@supabase/auth-js";

GoTrueClient.prototype.startAutoRefresh = async () => {};
// Isolated invocation: capture the real entrypoint and forbid real network.
let handler: ((req: Request) => Promise<Response>) | null = null;
const originalServe = Deno.serve;
Object.defineProperty(Deno, "serve", { configurable: true, value: (h: typeof handler) => { handler = h; } });
await import("./index.ts");
Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
async function cancel(row: Record<string, unknown>) {
  const originalFetch = globalThis.fetch;
  const names = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_API_KEY_SANDBOX", "ASAAS_ENV"];
  const previous = names.map((key) => Deno.env.get(key));
  const values = ["https://database.invalid", "test-anon", "test-service", "test-provider", "sandbox"];
  names.forEach((key, i) => Deno.env.set(key, values[i]));
  const assinatura: Record<string, unknown> = {
    id: "local-sub", plano: "presenca", status: "inadimplente", asaas_subscription_id: "sub_test",
    asaas_customer_id: "cus_test", data_vencimento: inDays(20), trial_ends_at: inDays(-5),
    ciclo_contratado: "mensal", ciclos_pagos: 0, counted_payment_ids: [], compromisso_meses: 12, ...row,
  };
  let patch: Record<string, unknown> | undefined;
  let deleted = false;
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    let data: unknown;
    if (url.hostname === "database.invalid") {
      if (url.pathname === "/auth/v1/user") data = { id: "test-user", aud: "authenticated", role: "authenticated" };
      else if (url.pathname === "/rest/v1/profiles") data = { email: "cliente@teste.com.br", account_type: "individual" };
      else if (url.pathname === "/rest/v1/assinaturas" && req.method === "PATCH") {
        patch = await req.json();
        data = [{ id: assinatura.id }];
      } else if (url.pathname === "/rest/v1/assinaturas" && req.method === "GET") {
        if (url.search.includes("neq.")) data = [];
        else {
          // URLSearchParams decodes PostgREST's select; unselected properties are absent.
          const columns = (url.searchParams.get("select") ?? "").split(",").map((column) => column.trim());
          data = Object.fromEntries(columns.filter((column) => column in assinatura).map((column) => [column, assinatura[column]]));
        }
      } else throw new Error(`Unexpected database request: ${req.method} ${url}`);
    } else if (url.hostname === "sandbox.asaas.com") {
      const path = url.pathname.replace("/api/v3", "");
      if (path === "/subscriptions/sub_test" && req.method === "DELETE") { deleted = true; data = { id: "sub_test", deleted: true }; }
      else if (path === "/subscriptions/sub_test" && req.method === "GET") data = { id: "sub_test", customer: "cus_test", status: "ACTIVE", deleted };
      else if (path === "/subscriptions" && req.method === "GET") data = { data: deleted ? [] : [{ id: "sub_test", customer: "cus_test", status: "ACTIVE" }], hasMore: false };
      else if (path === "/customers" && req.method === "GET") data = { data: [], hasMore: false };
      else throw new Error(`Unexpected provider request: ${req.method} ${url}`);
    } else throw new Error("Network escape forbidden");
    return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  };
  try {
    assert(handler);
    const token = `${btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${btoa(JSON.stringify({ sub: "test-user", exp: 4102444800 }))}.c2ln`;
    const response = await handler(new Request("https://function.invalid", {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", motivo: "teste" }),
    }));
    return { status: response.status, data: await response.json(), patch: patch!, deleted };
  } finally {
    globalThis.fetch = originalFetch;
    names.forEach((key, i) => { const value = previous[i]; if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value); });
  }
}

Deno.test("P156 a. 0 paid cycles, grace +1 day: real select preserves grace and removes provider subscription", async () => {
  const grace = inDays(1);
  const r = await cancel({ carencia_ate: grace });
  assertEquals(r.status, 200);
  assertEquals(r.patch.status, "cancelado");
  assertEquals(r.patch.data_vencimento, grace);
  assertEquals(r.data.acessoAte, grace);
  assertEquals(r.data.endsNow, false);
  assert(r.deleted);
});

Deno.test("P156 b. 0 paid cycles, grace -1 day: access ends approximately now", async () => {
  const before = Date.now();
  const r = await cancel({ carencia_ate: inDays(-1) });
  assertEquals(r.status, 200);
  assertEquals(r.patch.status, "cancelado");
  assertEquals(r.data.endsNow, true);
  const end = new Date(r.patch.data_vencimento as string).getTime();
  assert(end >= before && end <= Date.now());
  assertEquals(r.data.acessoAte, r.patch.data_vencimento);
  assert(r.deleted);
});

Deno.test("P156 c. 1 paid cycle, grace +1 day: paid +20-day access remains unchanged", async () => {
  const due = inDays(20);
  const r = await cancel({ carencia_ate: inDays(1), ciclos_pagos: 1, data_vencimento: due });
  assertEquals(r.status, 200);
  assertEquals(r.patch.status, "cancelado");
  assertEquals("data_vencimento" in r.patch, false);
  assertEquals(r.data.acessoAte, due);
  assertEquals(r.data.endsNow, false);
  assert(r.deleted);
});
