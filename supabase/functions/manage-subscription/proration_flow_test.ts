import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GoTrueClient } from "npm:@supabase/auth-js";
import { prorationDay } from "../_shared/proration.ts";

// Disable SDK background refresh only in this isolated test process.
GoTrueClient.prototype.startAutoRefresh = async () => {};

// Real entrypoints, intercepted HTTP only: no provider/database request can escape.
const handlers: Record<string, (req: Request) => Promise<Response>> = {};
const originalServe = Deno.serve;
for (const name of ["manage-subscription", "agency-manage-brand"]) {
  Object.defineProperty(Deno, "serve", { configurable: true, value: (handler: (req: Request) => Promise<Response>) => { handlers[name] = handler; } });
  await import(`../${name}/index.ts`);
}
Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });

async function run(name: string, options: { due?: string; account?: string; duplicate?: boolean; lookupFail?: boolean; noNextDue?: boolean; postFail?: boolean; pendingFail?: boolean; annual?: boolean; subNextDue?: string; noPending?: boolean; overdue?: boolean; existing?: Record<string, Array<Record<string, unknown>>>; body?: Record<string, unknown> } = {}) {
  const originalFetch = globalThis.fetch;
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_API_KEY_SANDBOX", "ASAAS_ENV"];
  const previous = envNames.map((key) => Deno.env.get(key));
  const values = ["https://database.invalid", "test-anon", "test-service", "test-provider", "sandbox"];
  envNames.forEach((key, i) => Deno.env.set(key, values[i]));
  const calls: { url: string; method: string; body: any }[] = [];
  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (...args) => logs.push(args.join(" "));
  const subscription = { id: "local-sub", plano: "presenca", status: "ativo", asaas_subscription_id: "sub_test", asaas_customer_id: "cus_test", ciclo_contratado: options.annual ? "anual" : "mensal", ciclos_pagos: 1 };
  const brandId = "11111111-1111-4111-8111-111111111111";
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = req.method === "POST" || req.method === "PUT" || req.method === "PATCH" ? await req.json() : null;
    calls.push({ url: req.url, method: req.method, body });
    let data: unknown;
    let status = 200;
    if (url.hostname === "database.invalid") {
      if (url.pathname === "/auth/v1/user") data = { id: "test-user", aud: "authenticated", role: "authenticated" };
      else if (req.method === "PATCH") data = name === "agency-manage-brand" ? [{ id: "row" }] : null;
      else if (url.pathname === "/rest/v1/profiles") data = { account_type: options.account ?? (name === "agency-manage-brand" ? "agency" : "individual") };
      else if (url.pathname === "/rest/v1/assinaturas") data = subscription;
      else if (url.pathname === "/rest/v1/agency_brands") data = [
        { id: "existing", brand_id: "22222222-2222-4222-8222-222222222222", plano: "presenca", status: "ativo" },
        { id: "new", brand_id: brandId, plano: null, status: "rascunho" },
      ];
      else throw new Error(`Unexpected mocked database path: ${url.pathname}`);
    } else if (url.hostname === "sandbox.asaas.com") {
      if (url.pathname.endsWith("/subscriptions/sub_test")) data = { value: 497, cycle: "MONTHLY", customer: "cus_test", nextDueDate: options.noNextDue ? null : (options.subNextDue ?? "2099-11-17") };
      else if (url.pathname.endsWith("/subscriptions/sub_test/payments")) {
        status = options.pendingFail ? 503 : 200;
        // P69b: agência consulta PENDING e OVERDUE separadamente.
        if (name === "agency-manage-brand" && url.searchParams.get("status") === "OVERDUE") data = { data: options.overdue ? [{ status: "OVERDUE", dueDate: "2000-01-01" }] : [], hasMore: false };
        else data = { data: options.noPending ? [] : [{ status: "PENDING", dueDate: options.due ?? "2099-11-17" }], hasMore: false };
      }
      // Verificação do cancelamento fail-closed: nenhuma outra assinatura viva.
      else if (url.pathname === "/api/v3/subscriptions" && req.method === "GET") data = { data: [], hasMore: false };
      else if (url.pathname === "/api/v3/payments" && req.method === "GET") {
        status = options.lookupFail ? 503 : 200;
        const ref = url.searchParams.get("externalReference");
        const value = name === "agency-manage-brand" ? 497 : 400;
        data = { data: options.existing
          ? (options.existing[ref ?? ""] ?? []).map((r) => ({ externalReference: ref, customer: "cus_test", value, ...r }))
          : options.duplicate ? [{ externalReference: ref, customer: "cus_test", value, status: "PENDING", invoiceUrl: "https://invoice.invalid/existing" }] : [] };
      } else if (url.pathname === "/api/v3/payments" && req.method === "POST") {
        if (options.postFail) throw new Error("mocked provider network failure");
        data = name === "agency-manage-brand" ? { id: "pay_new", invoiceUrl: "https://invoice.invalid/new" } : { invoiceUrl: "https://invoice.invalid/new" };
      }
      else if (name === "agency-manage-brand" && url.pathname.startsWith("/api/v3/payments/") && req.method === "DELETE") data = { deleted: true };
      else throw new Error(`Unexpected mocked provider path: ${url.pathname}`);
    } else throw new Error("Network escape forbidden");
    return new Response(data === null ? null : JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  };
  try {
    const token = `${btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${btoa(JSON.stringify({ sub: "test-user", exp: 4102444800 }))}.c2ln`;
    const handler = handlers[name];
    assert(handler);
    const response = await handler(new Request("https://function.invalid", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(options.body ?? (name === "agency-manage-brand" ? { action: "add_brand", brand_id: brandId, plano: "presenca" } : { action: "change_plan", plano: "influencia" })) }));
    return { status: response.status, data: await response.json(), calls, logs };
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
    envNames.forEach((key, i) => { const value = previous[i]; if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value); });
  }
}

// P69b: ramo de agência reescrito abaixo (regra "só vale depois de pago").
for (const name of ["manage-subscription"]) {
  Deno.test(`${name}: current open invoice suppresses proration`, async () => {
    const result = await run(name, { due: "2000-01-01" });
    assertEquals(result.status, 200);
    assertEquals(result.data.proRata, null);
    assertEquals(result.calls.filter((c) => c.method === "POST" && c.url.includes("/api/v3/payments")).length, 0);
  });
}
Deno.test("manage-subscription: agency 409 guard preserved without provider calls", async () => {
  const result = await run("manage-subscription", { account: "agency" });
  assertEquals(result.status, 409);
  assertEquals(result.data.error, "agencia_usa_faturamento_consolidado");
  assertEquals(result.calls.filter((c) => c.url.includes("asaas.com")).length, 0);
});
// Both entrypoints route through the shared decideProration: same reference-due rule and log fields.
const plusDays = (n: number) => new Date(Date.parse(prorationDay(new Date())!) + n * 86_400_000).toISOString().slice(0, 10);
for (const name of ["manage-subscription"]) {
  Deno.test(`${name}: earliest future pending overrides advanced subscription nextDueDate`, async () => {
    const result = await run(name, { due: plusDays(10), subNextDue: plusDays(40) });
    assertEquals(result.status, 200);
    if (name === "agency-manage-brand") assertEquals(result.data.proRata.days, 10);
    const log = result.logs.find((l) => l.startsWith("proration diagnostic:"))!;
    const entry = JSON.parse(log.slice("proration diagnostic:".length));
    assertEquals([entry.nextDueDate, entry.referenceDue, entry.referenceSource, entry.daysLeft], [plusDays(40), plusDays(10), "pending", 10]);
  });
}

// Card only + never reuse a paid charge, asserted on the outgoing request body.
const posts = (r: { calls: { url: string; method: string; body: any }[] }) => r.calls.filter((c) => c.method === "POST" && c.url.includes("/api/v3/payments"));
const diagnostic = (logs: string[]) => JSON.parse(logs.find((l) => l.startsWith("proration diagnostic:"))!.slice("proration diagnostic:".length));
const baseRef = (name: string) => name === "agency-manage-brand" ? "prorata:local-sub:agency:11111111-1111-4111-8111-111111111111" : "prorata:local-sub:influencia";
Deno.test("manage-subscription: fidelidade fee POST uses billingType CREDIT_CARD", async () => {
  const result = await run("manage-subscription", { annual: true, body: { action: "cancel" } });
  assertEquals(result.status, 200);
  assertEquals(posts(result).length, 1);
  assertEquals(posts(result)[0].body.billingType, "CREDIT_CARD");
  assert(String(posts(result)[0].body.externalReference).startsWith("fidelidade:local-sub:"));
});

// ---------- P69b: agência — aumento só vale depois da cobrança proporcional paga ----------
import { BLOCK_MESSAGES, MSG_COBRANCA_NAO_GERADA } from "../agency-manage-brand/messages.ts";
const AG = "agency-manage-brand";
const agDiag = (logs: string[]) => JSON.parse(logs.find((l) => l.startsWith("agency proration diagnostic:"))!.slice("agency proration diagnostic:".length));
const puts = (r: { calls: { url: string; method: string; body: any }[] }) => r.calls.filter((c) => c.method === "PUT" && c.url.includes("/subscriptions/sub_test"));
const patches = (r: { calls: { url: string; method: string; body: any }[] }, table: string) => r.calls.filter((c) => c.method === "PATCH" && c.url.includes(`/rest/v1/${table}`));
const prorata = (days: number) => Math.round((497 * days / 30) * 100) / 100;
const assertNothingApplied = (r: Awaited<ReturnType<typeof run>>) => {
  assertEquals(posts(r).length, 0);
  assertEquals(puts(r).length, 0);
  // Única gravação permitida: a limpeza de reservas vencidas (só zera colunas pendentes).
  const writes = r.calls.filter((c) => c.method === "PATCH");
  assert(writes.every((w) => w.url.includes("/rest/v1/agency_brands") && Object.values(w.body).every((v) => v === null)), JSON.stringify(writes.map((w) => w.body)));
};

Deno.test(`${AG}: 10 days -> one CREDIT_CARD charge due today+3, pending only, no PUT`, async () => {
  const r = await run(AG, { due: plusDays(10), subNextDue: plusDays(10) });
  assertEquals(r.status, 200);
  assertEquals([r.data.ok, r.data.mode, r.data.diferenca, r.data.dueDate], [true, "pending_payment", prorata(10), plusDays(3)]);
  assertEquals(posts(r).length, 1);
  const body = posts(r)[0].body;
  assertEquals(body.billingType, "CREDIT_CARD");
  assert(/^prorata:local-sub:agency:11111111-1111-4111-8111-111111111111:\d+$/.test(body.externalReference), body.externalReference);
  assertEquals([body.value, body.dueDate], [prorata(10), plusDays(3)]);
  assertEquals(puts(r).length, 0);
  assertEquals(patches(r, "assinaturas").length, 0);
  const brandWrites = patches(r, "agency_brands");
  assert(brandWrites.length > 0);
  for (const w of brandWrites) {
    assert(!("plano" in w.body) && !("status" in w.body), JSON.stringify(w.body));
    assert(Object.keys(w.body).every((k) => k.startsWith("upgrade_pendente_") || k === "upgrade_ultimo_payment_id"), JSON.stringify(w.body));
  }
  assert(brandWrites.some((w) => w.body.upgrade_pendente_payment_id === "pay_new"));
});
Deno.test(`${AG}: exactly 3 days -> charge due the day before the monthly due date`, async () => {
  const r = await run(AG, { due: plusDays(3), subNextDue: plusDays(3) });
  assertEquals([r.status, r.data.mode], [200, "pending_payment"]);
  assertEquals(posts(r).length, 1);
  assertEquals(posts(r)[0].body.dueDate, plusDays(2));
  assertEquals(puts(r).length, 0);
});
Deno.test(`${AG}: 2 days -> included_now, PUT first then brand and subscription, no charge`, async () => {
  const r = await run(AG, { due: plusDays(2), subNextDue: plusDays(2) });
  assertEquals([r.status, r.data.mode], [200, "included_now"]);
  assertEquals(posts(r).length, 0);
  const iPut = r.calls.findIndex((c) => c.method === "PUT" && c.url.includes("/subscriptions/sub_test"));
  const iBrand = r.calls.findIndex((c) => c.method === "PATCH" && c.url.includes("/rest/v1/agency_brands") && c.body.plano === "presenca");
  const iSub = r.calls.findIndex((c) => c.method === "PATCH" && c.url.includes("/rest/v1/assinaturas"));
  assert(iPut >= 0 && iBrand > iPut && iSub > iBrand, JSON.stringify([iPut, iBrand, iSub]));
  assertEquals(r.calls[iPut].body.value, 994);
});
Deno.test(`${AG}: monthly PENDING due today -> included_now without charge`, async () => {
  const r = await run(AG, { due: plusDays(0), subNextDue: plusDays(0) });
  assertEquals([r.status, r.data.mode], [200, "included_now"]);
  assertEquals(posts(r).length, 0);
});
Deno.test(`${AG}: OVERDUE monthly -> mensalidade_vencida, nothing written`, async () => {
  const r = await run(AG, { due: plusDays(10), subNextDue: plusDays(10), overdue: true });
  assertEquals(r.status, 200);
  assertEquals([r.data.ok, r.data.reason, r.data.message], [false, "mensalidade_vencida", BLOCK_MESSAGES.mensalidade_vencida]);
  assertNothingApplied(r);
});
Deno.test(`${AG}: pending lookup 503 -> pending_lookup_failed, nothing written`, async () => {
  const r = await run(AG, { pendingFail: true });
  assertEquals([r.status, r.data.ok, r.data.reason], [200, false, "pending_lookup_failed"]);
  assertNothingApplied(r);
});
Deno.test(`${AG}: no next due and no pending -> no_next_due, nothing written`, async () => {
  const r = await run(AG, { noNextDue: true, noPending: true });
  assertEquals([r.status, r.data.ok, r.data.reason], [200, false, "no_next_due"]);
  assertNothingApplied(r);
});
Deno.test(`${AG}: POST network failure -> 502, reservation released, plano/status never written, no PUT`, async () => {
  const r = await run(AG, { due: plusDays(10), subNextDue: plusDays(10), postFail: true });
  assertEquals(r.status, 502);
  assertEquals(r.data.error, MSG_COBRANCA_NAO_GERADA);
  assertEquals(puts(r).length, 0);
  assertEquals(patches(r, "assinaturas").length, 0);
  const brandWrites = patches(r, "agency_brands");
  assert(brandWrites.every((w) => !("plano" in w.body) && !("status" in w.body)));
  const iReserve = r.calls.findIndex((c) => c.method === "PATCH" && c.body?.upgrade_pendente_plano === "presenca");
  const iPost = r.calls.findIndex((c) => c.method === "POST" && c.url.includes("/api/v3/payments"));
  const iRelease = r.calls.findIndex((c, i) => i > iPost && c.method === "PATCH" && c.url.includes("/rest/v1/agency_brands") && c.body.upgrade_pendente_em === null);
  assert(iReserve >= 0 && iPost > iReserve && iRelease > iPost, JSON.stringify([iReserve, iPost, iRelease]));
});
Deno.test(`${AG}: ciclo_contratado anual still uses the 30-day cycle`, async () => {
  const r = await run(AG, { annual: true, due: plusDays(30), subNextDue: plusDays(30) });
  assertEquals([r.status, r.data.mode], [200, "pending_payment"]);
  // Vencimento exatamente 30 dias à frente: o proporcional é a diferença mensal inteira, no preço mensal (497, não 397).
  const d = agDiag(r.logs);
  assertEquals([d.decision.daysLeft, r.data.diferenca, d.delta], [30, 497, 497]);
  assertEquals([d.cycleDays, d.ciclo], [30, "mensal"]);
});
Deno.test(`${AG}: earliest future pending overrides advanced subscription nextDueDate`, async () => {
  const r = await run(AG, { due: plusDays(10), subNextDue: plusDays(40) });
  assertEquals(r.status, 200);
  const d = agDiag(r.logs);
  assertEquals([d.nextDue, d.decision.referenceDue, d.decision.daysLeft], [plusDays(40), plusDays(10), 10]);
  assertEquals(r.data.diferenca, prorata(10));
});
