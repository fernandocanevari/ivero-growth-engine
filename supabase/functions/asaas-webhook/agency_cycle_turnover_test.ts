import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleAgencyCycleTurnover, type AgencyTurnoverStore, type TurnoverLink, type TurnoverPayment } from "./agency-cycle-turnover.ts";

let webhookHandler: ((req: Request) => Promise<Response>) | undefined;
const originalServe = Deno.serve;
try {
  Deno.serve = ((handler: (req: Request) => Promise<Response>) => { webhookHandler = handler; return {} as ReturnType<typeof Deno.serve>; }) as typeof Deno.serve;
  await import("./index.ts");
} finally { Deno.serve = originalServe; }

function world(options: { links?: TurnoverLink[]; value?: number; accountType?: string } = {}) {
  const w = {
    links: options.links ?? [
      { id: "LA", brand_id: "A", plano: "presenca", status: "ativo" },
      { id: "LB", brand_id: "B", plano: "autoridade", status: "ativo", saida_agendada_em: "2026-11-20" },
    ],
    calls: [] as { method: string; body: Record<string, unknown> | null }[],
    writes: [] as Record<string, unknown>[],
    subPatches: [] as Record<string, unknown>[],
    throwStore: false, putStatus: 200, simulateConcurrentClear: false,
  };
  const find = (id: string) => w.links.find((l) => l.id === id);
  const store: AgencyTurnoverStore = {
    subscription: (id) => {
      if (w.throwStore) throw new Error("store unavailable");
      return Promise.resolve(id === "sub_1" ? { id: "S", user_id: "agency", asaas_subscription_id: "sub_1" } : null);
    },
    accountType: () => Promise.resolve(options.accountType ?? "agency"),
    links: () => Promise.resolve(w.links.map((l) => ({ ...l }))),
    applyDeparture: (id, due) => {
      const l = find(id);
      if (w.simulateConcurrentClear && l) l.saida_agendada_em = null;
      if (!l?.saida_agendada_em || l.saida_agendada_em > due) return Promise.resolve({ rows: 0 });
      const patch = { status: "removido", saida_agendada_em: null };
      Object.assign(l, patch); w.writes.push(patch);
      return Promise.resolve({ rows: 1 });
    },
    applyLowerPlan: (id, due, scheduledPlan, scheduledDate) => {
      const l = find(id);
      if (!l?.plano_agendado_em || l.plano_agendado_em > due || l.plano_agendado_em !== scheduledDate || l.plano_agendado !== scheduledPlan || l.saida_agendada_em) return Promise.resolve({ rows: 0 });
      const patch = { plano: scheduledPlan, plano_agendado: null, plano_agendado_em: null };
      Object.assign(l, patch); w.writes.push(patch);
      return Promise.resolve({ rows: 1 });
    },
    updateSubscription: (_id, patch) => { w.subPatches.push(patch); return Promise.resolve({ rows: 1 }); },
  };
  const call = (_path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    w.calls.push({ method, body: init.body ? JSON.parse(String(init.body)) : null });
    return Promise.resolve({ ok: method === "GET" || w.putStatus < 300, status: method === "GET" ? 200 : w.putStatus, json: { value: options.value ?? 497 }, text: "" });
  };
  const payment: TurnoverPayment = { id: "pay_monthly", subscription: "sub_1", dueDate: "2026-11-20", externalReference: "agency" };
  const send = (p: TurnoverPayment = payment, event = "PAYMENT_CONFIRMED") => handleAgencyCycleTurnover(store, call, event, p);
  return { w, send, payment };
}
Deno.test("P78 C1: equal due date removes departing brand and updates label/total without redundant PUT", async () => {
  const { w, send } = world(); await send();
  assertEquals([w.links[1].status, w.links[1].saida_agendada_em], ["removido", null]);
  assertEquals(w.subPatches, [{ plano: "presenca", valor_consolidado: 497, desconto_volume_pct: 0 }]);
  assertEquals(w.calls.map((c) => c.method), ["GET"]);
});
Deno.test("P78 C1: differing Asaas value triggers one next-total PUT", async () => {
  const { w, send } = world({ value: 1994 }); await send();
  assertEquals(w.calls.map((c) => c.method), ["GET", "PUT"]);
  assertEquals(w.calls[1].body, { value: 497, updatePendingPayments: true, description: "Ivero — Agência (1 marcas)" });
});
Deno.test("P78 C1: turnover recomputes volume discount from the database", async () => {
  const { w, send } = world({ value: 1341.9, links: [
    { id: "LA", brand_id: "A", status: "ativo", plano: "presenca" },
    { id: "LB", brand_id: "B", status: "ativo", plano: "presenca" },
    { id: "LC", brand_id: "C", status: "ativo", plano: "presenca" },
    { id: "LD", brand_id: "D", status: "ativo", plano: "autoridade", saida_agendada_em: "2026-11-20" },
  ] });
  await send();
  assertEquals(w.subPatches, [{ plano: "presenca", valor_consolidado: 1341.9, desconto_volume_pct: 10 }]);
  assertEquals(w.calls.map((c) => c.method), ["GET"]);
});
Deno.test("P78 C2: lower plan applies at due date and clears both plan schedule fields", async () => {
  const { w, send, payment } = world({ value: 994, links: [
    { id: "LA", brand_id: "A", plano: "presenca", status: "ativo" },
    { id: "LB", brand_id: "B", plano: "autoridade", status: "ativo", plano_agendado: "presenca", plano_agendado_em: "2026-11-20" },
  ] });
  await send(payment, "PAYMENT_RECEIVED");
  assertEquals([w.links[1].plano, w.links[1].plano_agendado, w.links[1].plano_agendado_em], ["presenca", null, null]);
  assertEquals(w.subPatches, [{ plano: "presenca", valor_consolidado: 994, desconto_volume_pct: 0 }]);
});
Deno.test("P78 C3: due date before schedule causes no writes or Asaas calls", async () => {
  const { w, send, payment } = world(); await send({ ...payment, dueDate: "2026-11-19" });
  assertEquals(w.writes, []); assertEquals(w.subPatches, []); assertEquals(w.calls, []);
  assertEquals(w.links[1].status, "ativo");
});
Deno.test("P78 C4: replay is idempotent and has no writes or provider calls", async () => {
  const { w, send } = world(); await send(); w.writes.length = 0; w.calls.length = 0; w.subPatches.length = 0;
  await send(); assertEquals(w.writes, []); assertEquals(w.subPatches, []); assertEquals(w.calls, []);
});
Deno.test("P78 C4: concurrent schedule clear prevents turnover side effects", async () => {
  const { w, send } = world(); w.simulateConcurrentClear = true;
  await send(); assertEquals(w.writes, []); assertEquals(w.calls, []); assertEquals(w.subPatches, []);
});
for (const ref of ["prorata:S:agency:B:1", "agency-prorata:S:B", "penalty:S", "fidelity:S", "fidelidade:S"]) {
  Deno.test(`P78 C5: ${ref} never turns over the monthly subscription`, async () => {
    const { w, send, payment } = world(); await send({ ...payment, externalReference: ref });
    assertEquals(w.writes, []); assertEquals(w.calls, []); assertEquals(w.subPatches, []);
  });
}
Deno.test("P78 C5/C7: individual account, other subscription, missing due and other events are untouched", async () => {
  const individual = world({ accountType: "individual" }); await individual.send();
  assertEquals(individual.w.writes, []); assertEquals(individual.w.calls, []); assertEquals(individual.w.subPatches, []);
  const x = world();
  await x.send({ ...x.payment, subscription: "sub_other" });
  await x.send({ ...x.payment, dueDate: null });
  await x.send(x.payment, "PAYMENT_OVERDUE");
  assertEquals(x.w.writes, []); assertEquals(x.w.calls, []); assertEquals(x.w.subPatches, []);
});
Deno.test("P78 C6: store exceptions and Asaas 500 never escape or change the successful response", async () => {
  for (const failure of ["store", "asaas"]) {
    const { w, send } = world({ value: 1994 });
    if (failure === "store") w.throwStore = true; else w.putStatus = 500;
    const logs: string[] = []; const original = console.error;
    console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
    let response: Response;
    try {
      // Same successful response boundary as the webhook; rejection fails this test.
      await send(); response = new Response(JSON.stringify({ received: true }), { status: 200 });
    } finally { console.error = original; }
    assertEquals(response.status, 200); await response.text();
    assert(logs.some((line) => line.startsWith("ALERTA agência: virada de ciclo não aplicada") && line.includes("pay_monthly")));
  }
});

for (const scenario of ["agency", "individual", "store_failure", "asaas_failure"]) {
  Deno.test({ name: `P78 HTTP webhook: ${scenario} monthly confirmation preserves HTTP 200`, sanitizeOps: false, sanitizeResources: false, fn: async () => {
    const handler = webhookHandler;
    if (!handler) throw new Error("webhook handler missing");
    const originalFetch = globalThis.fetch;
    const originalGet = Deno.env.get;
    const originalInterval = globalThis.setInterval;
    const originalError = console.error;
    const timers: number[] = [];
    const logs: string[] = [];
    const row: Record<string, unknown> = { id: "S", user_id: "agency", asaas_subscription_id: "sub_1", status: "ativo", plano: "autoridade", plano_pretendido: null, ciclo_contratado: "mensal", ciclos_pagos: 1 };
    const links: Record<string, unknown>[] = scenario === "individual" ? [] : [
      { id: "LA", brand_id: "A", status: "ativo", plano: "presenca", plano_pretendido: null, saida_agendada_em: null, plano_agendado: null, plano_agendado_em: null },
      { id: "LB", brand_id: "B", status: "ativo", plano: "autoridade", plano_pretendido: null, saida_agendada_em: "2026-11-20", plano_agendado: null, plano_agendado_em: null },
    ];
    const providerCalls: string[] = [];
    let claimCalls = 0;
    Deno.env.get = (key: string) => ({ SUPABASE_URL: "https://p78.example.test", SUPABASE_SERVICE_ROLE_KEY: "fake-service", ASAAS_WEBHOOK_TOKEN: "fake-webhook", ASAAS_ENV: "sandbox", ASAAS_API_KEY_SANDBOX: "fake-asaas" } as Record<string, string>)[key];
    globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => { const timer = originalInterval(...args); timers.push(timer); return timer; }) as typeof setInterval;
    console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
    globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      if (url.hostname === "sandbox.asaas.com") {
        providerCalls.push(req.method);
        return new Response(JSON.stringify({ value: scenario === "asaas_failure" ? 1994 : 497 }), { status: scenario === "asaas_failure" && req.method === "PUT" ? 500 : 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.hostname !== "p78.example.test") throw new Error("unexpected host");
      const table = url.pathname.split("/").pop();
      const patch = req.method === "GET" ? null : await req.json();
      let data: unknown = null;
      if (table === "claim_subscription_payment") {
        claimCalls++;
        row.ciclos_pagos = 2;
        data = { counted: true, ciclos_pagos: 2 };
      } else if (table === "assinaturas") {
        if (req.method === "PATCH") Object.assign(row, patch);
        data = row;
      } else if (table === "profiles") {
        if (scenario === "store_failure") return new Response(JSON.stringify({ message: "profile read failed" }), { status: 500, headers: { "Content-Type": "application/json" } });
        data = { account_type: scenario === "individual" ? "individual" : "agency" };
      } else if (table === "agency_brands") {
        let matches = links;
        const id = url.searchParams.get("id");
        if (id) matches = matches.filter((l) => `eq.${l.id}` === id);
        if (url.searchParams.get("status") === "eq.ativo") matches = matches.filter((l) => l.status === "ativo");
        if (req.method === "PATCH") {
          matches = matches.filter((l) => typeof l.saida_agendada_em === "string" && l.saida_agendada_em <= "2026-11-20");
          matches.forEach((l) => Object.assign(l, patch));
        }
        data = matches;
      } else throw new Error(`unexpected table ${table}`);
      return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    try {
      const response = await handler(new Request("https://function.example.test", { method: "POST", headers: { "asaas-access-token": "fake-webhook", "Content-Type": "application/json" }, body: JSON.stringify({ event: "PAYMENT_CONFIRMED", payment: { id: "pay_monthly", subscription: "sub_1", customer: "cus_1", dueDate: "2026-11-20", externalReference: "agency" } }) }));
      assertEquals(response.status, 200);
      assertEquals(await response.json(), { received: true });
      assertEquals(claimCalls, 1);
      if (scenario === "agency" || scenario === "asaas_failure") {
        assertEquals([links[1].status, links[1].saida_agendada_em], ["removido", null]);
        assertEquals([row.plano, row.valor_consolidado], ["presenca", 497]);
      }
      if (scenario === "individual") {
        assertEquals(providerCalls, []); assertEquals(links, []); assertEquals(row.plano, "autoridade");
      }
      if (scenario.endsWith("failure")) assert(logs.some((l) => l.startsWith("ALERTA agência: virada de ciclo não aplicada")));
    } finally {
      timers.forEach(clearInterval);
      globalThis.fetch = originalFetch; Deno.env.get = originalGet;
      globalThis.setInterval = originalInterval; console.error = originalError;
    }
  } });
}