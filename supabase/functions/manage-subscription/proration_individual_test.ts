import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GoTrueClient } from "npm:@supabase/auth-js";
import { prorationDay } from "../_shared/proration.ts";

// Real handler, intercepted HTTP only; run in an isolated Deno test worker.
GoTrueClient.prototype.startAutoRefresh = async () => {};
let handler: ((req: Request) => Promise<Response>) | null = null;
const originalServe = Deno.serve;
Object.defineProperty(Deno, "serve", { configurable: true, value: (h: (req: Request) => Promise<Response>) => { handler = h; } });
await import("./index.ts");
Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });

async function run(days: number, annual = false) {
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_API_KEY_SANDBOX", "ASAAS_ENV"];
  const previous = envNames.map((key) => Deno.env.get(key));
  const values = ["https://database.invalid", "test-anon", "test-service", "test-provider", "sandbox"];
  envNames.forEach((key, i) => Deno.env.set(key, values[i]));
  const today = prorationDay(new Date());
  assert(today);
  const plusDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const due = plusDays(days);
  const calls: { url: string; method: string; body: Record<string, unknown> | null }[] = [];
  const logs: string[] = [];
  console.log = (...args) => logs.push(args.join(" "));
  const subscription = { id: "local-sub", plano: "presenca", status: "ativo", asaas_subscription_id: "sub_test", asaas_customer_id: "cus_test", ciclo_contratado: annual ? "anual" : "mensal", ciclos_pagos: 1 };
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await req.json() : null;
    calls.push({ url: req.url, method: req.method, body });
    let data: unknown;
    if (url.hostname === "database.invalid") {
      if (url.pathname === "/auth/v1/user") data = { id: "test-user", aud: "authenticated", role: "authenticated" };
      else if (req.method === "PATCH" && url.pathname === "/rest/v1/assinaturas") data = [{ id: "local-sub" }];
      else if (url.pathname === "/rest/v1/profiles") data = { account_type: "individual" };
      else if (url.pathname === "/rest/v1/assinaturas") data = subscription;
      else throw new Error(`Unexpected mocked database path: ${url.pathname}`);
    } else if (url.hostname === "sandbox.asaas.com") {
      if (url.pathname.endsWith("/subscriptions/sub_test")) data = { value: annual ? 397 : 497, cycle: annual ? "YEARLY" : "MONTHLY", customer: "cus_test", nextDueDate: due };
      else if (url.pathname.endsWith("/subscriptions/sub_test/payments")) data = { data: [{ id: "pay_next", status: "PENDING", dueDate: due }], hasMore: false };
      else if (url.pathname === "/api/v3/payments" && req.method === "GET") data = { data: [], hasMore: false };
      else if (url.pathname === "/api/v3/payments" && req.method === "POST") data = { id: "pay_upgrade", invoiceUrl: "https://invoice.invalid/new" };
      else throw new Error(`Unexpected mocked provider path: ${url.pathname}`);
    } else throw new Error("Network escape forbidden");
    return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const token = `${btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${btoa(JSON.stringify({ sub: "test-user", exp: 4102444800 }))}.c2ln`;
    assert(handler);
    const response = await handler(new Request("https://function.invalid", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "change_plan", plano: "influencia" }) }));
    const data = await response.json();
    const line = logs.find((l) => l.startsWith("proration diagnostic:"));
    assert(line);
    const diagnostic = JSON.parse(line.slice("proration diagnostic:".length));
    const posts = calls.filter((c) => c.method === "POST" && c.url.includes("/api/v3/payments"));
    assertEquals(response.status, 200);
    assertEquals(data.mode, "pending_payment");
    assertEquals(posts.length, 1);
    const charge = posts[0]?.body;
    assert(charge);
    assertEquals(charge.dueDate, plusDays(3));
    assertEquals([diagnostic.referenceDue, diagnostic.referenceSource], [due, "pending"]);
    return { data, diagnostic, charge };
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
    envNames.forEach((key, i) => { const value = previous[i]; if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value); });
  }
}

// Monthly prices: 897 - 497 = 400; annual-row prices: 717 - 397 = 320.
for (const [dueDays, daysLeft, expected] of [[30, 30, 400], [40, 40, 533.33], [100, 60, 800], [10, 10, 133.33]]) {
  Deno.test(`P146 MONTHLY: due in ${dueDays} days → ${daysLeft} days, delta 400, charge ${expected}`, async () => {
    const r = await run(dueDays);
    assertEquals([r.diagnostic.cycleDays, r.diagnostic.delta, r.diagnostic.daysLeft], [30, 400, daysLeft]);
    assertEquals([r.data.diferenca, r.charge.value], [expected, expected]);
    assertEquals(r.charge.description, `Ivero — diferença proporcional do upgrade para Influência (${daysLeft} dia(s) restantes do ciclo atual)`);
  });
}

for (const [dueDays, daysLeft, expected] of [[200, 200, 175.34], [800, 730, 640]]) {
  Deno.test(`P146 YEARLY: due in ${dueDays} days → ${daysLeft} days, delta 320, charge ${expected}`, async () => {
    const r = await run(dueDays, true);
    assertEquals([r.diagnostic.cycleDays, r.diagnostic.delta, r.diagnostic.daysLeft], [365, 320, daysLeft]);
    assertEquals([r.data.diferenca, r.charge.value], [expected, expected]);
    assertEquals(r.charge.description, `Ivero — diferença proporcional do upgrade para Influência (${daysLeft} dia(s) restantes do ciclo atual)`);
  });
}