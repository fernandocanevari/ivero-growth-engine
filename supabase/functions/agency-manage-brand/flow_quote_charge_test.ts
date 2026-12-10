import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { increaseDelta, runAgencyAction, type AgencyStore, type LinkRow, type SubRow } from "./flow.ts";
import { quoteAgency } from "../_shared/agency-pricing.ts";
import { accessBrands, billingBrands } from "../_shared/agency-schedule.ts";
import type { PlanoKey } from "../_shared/pricing.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOW = new Date("2026-11-10T15:00:00Z"); // Fixed Brasília calendar day: 2026-11-10.
const plus = (days: number) => new Date(Date.parse("2026-11-10") + days * 86_400_000).toISOString().slice(0, 10);

type Options = {
  links?: LinkRow[];
  status?: string;
  binding?: string | null;
  nextDue?: string | null;
  pending?: unknown[];
  overdue?: unknown[];
  failPath?: "subscription" | "pending" | "overdue";
  throws?: boolean;
  callMissing?: boolean;
};

function world(options: Options = {}) {
  const links: LinkRow[] = (options.links ?? [
    { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
    { id: "L-B", brand_id: B, plano: "presenca", status: "removido" },
  ]).map((l) => ({ ...l }));
  const sub: SubRow = {
    id: "local-sub", status: options.status ?? "ativo", ciclo_contratado: "mensal",
    asaas_subscription_id: options.binding === undefined ? "sub_1" : options.binding,
    asaas_customer_id: "cus_1", trial_ends_at: plus(10),
  };
  const calls: { path: string; method: string; body: Record<string, unknown> | null }[] = [];
  const writes: { name: string; args: unknown[] }[] = [];
  const write = (name: string, args: unknown[]) => {
    writes.push({ name, args });
    return Promise.resolve({ rows: 1 });
  };
  const find = (id: string) => {
    const link = links.find((l) => l.id === id);
    if (!link) throw new Error("Missing test link");
    return link;
  };
  const store: AgencyStore = {
    accountType: () => Promise.resolve("agency"),
    subscription: () => Promise.resolve({ ...sub }),
    links: () => Promise.resolve(links.map((l) => ({ ...l }))),
    clearStale: (...args) => write("clearStale", args),
    reserve: (...args) => {
      Object.assign(find(args[0]), { upgrade_pendente_plano: args[1], upgrade_pendente_em: args[2] });
      return write("reserve", args);
    },
    release: (...args) => write("release", args),
    savePending: (...args) => {
      Object.assign(find(args[0]), args[2]);
      return write("savePending", args);
    },
    clearPending: (...args) => write("clearPending", args),
    updateLink: (...args) => {
      Object.assign(find(args[0]), args[1]);
      return write("updateLink", args);
    },
    updateSubscription: (...args) => write("updateSubscription", args),
  };
  const call = (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ path, method, body: init.body ? JSON.parse(String(init.body)) : null });
    const res = (status: number, json: Record<string, unknown>) =>
      Promise.resolve({ ok: status < 300, status, json, text: JSON.stringify(json) });
    const fail = options.failPath === "subscription" ? path === "/subscriptions/sub_1"
      : options.failPath === "pending" ? path.includes("status=PENDING")
      : options.failPath === "overdue" ? path.includes("status=OVERDUE") : false;
    if (fail) return options.throws ? Promise.reject(new Error("fake fetch failed")) : res(502, {});
    if (method === "GET" && path === "/subscriptions/sub_1") return res(200, {
      value: 497, customer: "cus_1", nextDueDate: options.nextDue === undefined ? plus(78) : options.nextDue,
    });
    if (method === "GET" && path.includes("status=PENDING")) return res(200, { data: options.pending ?? [], hasMore: false });
    if (method === "GET" && path.includes("status=OVERDUE")) return res(200, { data: options.overdue ?? [], hasMore: false });
    if (method === "POST" && path === "/payments") return res(200, { id: "pay_new", invoiceUrl: "https://asaas.test/i/pay_new" });
    if (method === "PUT") return res(200, {});
    throw new Error(`Unexpected fake Asaas call: ${method} ${path}`);
  };
  const run = (action: string, plano?: string, brandId = B) => runAgencyAction(
    { userId: "agency", action, brandId, plano },
    { store, call: options.callMissing ? null : call, now: () => NOW },
  );
  const oldBody = (plano?: PlanoKey, brandId = B) => {
    const current = billingBrands(links);
    let next = current.filter((b) => b.brand_id !== brandId);
    if (plano && brandId) next = [...next, { brand_id: brandId, plano }];
    return { before: quoteAgency(current, "mensal"), current: quoteAgency(accessBrands(links), "mensal"), after: quoteAgency(next, "mensal") };
  };
  // Every quote asserts GET-only traffic, zero writes, and unchanged snapshots.
  const quote = async (plano?: PlanoKey, brandId = B) => {
    const expected = oldBody(plano, brandId);
    const originalLinks = structuredClone(links);
    const originalSub = structuredClone(sub);
    const r = await run("quote", plano, brandId);
    assertEquals(r.status, 200);
    assertEquals(writes, []);
    assert(calls.every((c) => c.method === "GET"));
    assert(calls.every((c) => c.path === "/subscriptions/sub_1" || /^\/subscriptions\/sub_1\/payments\?status=(PENDING|OVERDUE)&limit=100&offset=\d+$/.test(c.path)));
    assertEquals(links, originalLinks);
    assertEquals(sub, originalSub);
    if (sub.status === "trial" && sub.asaas_subscription_id) {
      const current = links.filter((l) => l.status === "ativo" && (l.plano ?? l.plano_pretendido))
        .map((l) => ({ brand_id: l.brand_id, plano: (l.plano ?? l.plano_pretendido) as PlanoKey }));
      const next = plano ? [...current.filter((b) => b.brand_id !== brandId), { brand_id: brandId, plano }] : current;
      assertEquals(r.body, { before: quoteAgency(current, "mensal"), after: quoteAgency(next, "mensal") });
    } else {
      const { charge: _charge, ...snapshots } = r.body;
      assertEquals(snapshots, expected);
      assertEquals(JSON.stringify(snapshots), JSON.stringify(expected));
    }
    return r;
  };
  return { calls, writes, links, quote, run, oldBody };
}

async function parity(w: ReturnType<typeof world>, action: string, plano: PlanoKey, value: number) {
  const q = await w.quote(plano);
  assertEquals(q.body.charge, { kind: "charge", value, daysLeft: 78, referenceDue: plus(78) });
  assertEquals(w.calls.length, 3);
  const logs: { daysLeft: number; value: number }[] = [];
  const originalLog = console.log;
  let real: Awaited<ReturnType<typeof runAgencyAction>>;
  try {
    console.log = (...args: unknown[]) => {
      if (args[0] === "agency proration diagnostic:") logs.push(JSON.parse(String(args[1])).decision);
    };
    real = await w.run(action, plano);
  } finally { console.log = originalLog; }
  assertEquals([real.status, real.body.mode], [200, "pending_payment"]);
  const charge = q.body.charge as { value: number; daysLeft: number };
  assertEquals(charge.value, real.body.diferenca);
  assertEquals(logs.length, 1);
  assertEquals(charge.daysLeft, logs[0].daysLeft);
  assertEquals(charge.value, logs[0].value);
  assertEquals(w.calls.find((c) => c.method === "POST")?.body?.value, value);
}

Deno.test("P147 a: removed Presença parity — R$497 × 78/30 = R$1292.20, unchanged active snapshot", async () => {
  await parity(world(), "add_brand", "presenca", 1292.2);
});

Deno.test("P147 b: Presença → Influência parity — R$400 × 78/30 = R$1040", async () => {
  await parity(world({ links: [
    { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
    { id: "L-B", brand_id: B, plano: "presenca", status: "ativo" },
  ] }), "change_brand_plan", "influencia", 1040);
});

Deno.test("P147 c: next due in 2 days — immediate, no value", async () => {
  const q = await world({ nextDue: plus(2) }).quote("presenca");
  assertEquals(q.body.charge, { kind: "immediate", daysLeft: 2, referenceDue: plus(2) });
  assertEquals(Object.hasOwn(q.body.charge as object, "value"), false);
});

for (const plano of ["presenca", "influencia"] as const) {
  Deno.test(`P147 d: active Influência → ${plano} — lower/same plan returns null`, async () => {
    const w = world({ links: [{ id: "L-B", brand_id: B, plano: "influencia", status: "ativo" }] });
    assertEquals((await w.quote(plano)).body.charge, null);
    assertEquals(w.calls, []);
  });
}

for (const failPath of ["subscription", "pending", "overdue"] as const) {
  for (const throws of [false, true]) {
    Deno.test(`P147 e: ${failPath} read ${throws ? "throws" : "not ok"} — 200, unchanged totals, null`, async () => {
      assertEquals((await world({ failPath, throws }).quote("presenca")).body.charge, null);
    });
  }
}

const blockedCases: { name: string; options: Options }[] = [
  { name: "OVERDUE monthly", options: { overdue: [{ id: "monthly", status: "OVERDUE", dueDate: plus(-1) }] } },
  { name: "open target payment", options: { links: [{ id: "L-B", brand_id: B, plano: "presenca", status: "removido", upgrade_pendente_payment_id: "pay_open" }] } },
  { name: "fresh target reservation", options: { links: [{ id: "L-B", brand_id: B, plano: null, status: "ativo", upgrade_pendente_em: NOW.toISOString() }] } },
  { name: "inadimplente subscription", options: { status: "inadimplente" } },
  { name: "no Asaas call", options: { callMissing: true } },
  { name: "no provider binding", options: { binding: null } },
  { name: "missing target", options: { links: [] } },
  { name: "trial without binding", options: { status: "trial", binding: null } },
  { name: "no reference due", options: { nextDue: null } },
  { name: "another brand has an order", options: { links: [
    { id: "L-A", brand_id: A, plano: "presenca", status: "ativo", upgrade_pendente_payment_id: "pay_open" },
    { id: "L-B", brand_id: B, plano: "presenca", status: "removido" },
  ] } },
];
for (const { name, options } of blockedCases) {
  Deno.test(`P147 f/h: ${name} — charge null, GET-only, no store writes`, async () => {
    assertEquals((await world(options).quote("presenca")).body.charge, null);
  });
}

Deno.test("P147 g/h: quote without plano — exact old body, no charge key or Asaas reads", async () => {
  const w = world();
  const q = await w.quote();
  assertEquals(q.body, w.oldBody());
  assertEquals(Object.hasOwn(q.body, "charge"), false);
  assertEquals(w.calls, []);
});

Deno.test("P147 i/h: trial-bound quote — before/after only, no charge or reads/writes", async () => {
  const w = world({ status: "trial" });
  const q = await w.quote("presenca");
  assertEquals(Object.keys(q.body), ["before", "after"]);
  assertEquals(Object.hasOwn(q.body, "charge"), false);
  assertEquals(w.calls, []);
});

Deno.test("P147 snapshot math: scheduled exit/lower plan retain paid access, 3 brands give 10% discount", () => {
  // Presença 497 + Influência 897 + Autoridade 1497 = 2891; 10% off = 2601.90.
  const links: LinkRow[] = [
    { id: "L-A", brand_id: A, plano: "presenca", status: "ativo", saida_agendada_em: plus(78) },
    { id: "L-B", brand_id: B, plano: "influencia", status: "ativo", plano_agendado: "presenca" },
    { id: "L-C", brand_id: C, plano: "autoridade", status: "ativo" },
  ];
  const d = increaseDelta(links, B, "autoridade");
  assertEquals([d.accessBefore.total, d.accessAfter.total, d.delta], [2601.9, 3141.9, 540]);
});