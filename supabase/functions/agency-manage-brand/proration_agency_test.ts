// P145 — proporcional da agência cobre todos os dias até o próximo vencimento (teto 120). Supabase e Asaas em memória.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AGENCY_CYCLE_DAYS, AGENCY_MAX_PRORATION_DAYS, decideAgencyIncrease, runAgencyAction, type AgencyStore, type LinkRow } from "./flow.ts";
import { decideProration } from "../_shared/proration.ts";

const UID = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const SUBROW = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const NOW = new Date("2026-11-10T15:00:00Z"); // 12:00 Brasília, dia 10/11
const TODAY = "2026-11-10";
const plus = (n: number) => new Date(Date.parse(TODAY) + n * 86_400_000).toISOString().slice(0, 10);

type Link = LinkRow & Record<string, unknown>;
function world(opts: { nextDue?: string | null; pending?: unknown[]; overdue?: unknown[]; links?: Link[] } = {}) {
  const w = {
    links: (opts.links ?? [
      { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
      { id: "L-B", brand_id: B, plano: null, status: "ativo" },
    ]) as Link[],
    sub: { id: SUBROW, status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", asaas_customer_id: "cus_1" },
    subPatches: [] as Record<string, unknown>[],
    calls: [] as { path: string; method: string; body: any }[],
    saved: [] as Record<string, unknown>[],
  };
  const find = (id: string) => w.links.find((l) => l.id === id)!;
  const store: AgencyStore = {
    accountType: () => Promise.resolve("agency"),
    subscription: () => Promise.resolve(w.sub as never),
    links: () => Promise.resolve(w.links.map((l) => ({ ...l }))),
    clearStale: () => Promise.resolve({ rows: 0 }),
    reserve: (id, plano, at, cut) => {
      const l = find(id);
      const others = w.links.some((o) => o.id !== id && (o.upgrade_pendente_em || o.upgrade_pendente_payment_id));
      if (others) return Promise.resolve({ error: "duplicate key", conflict: true, rows: 0 });
      if (l.upgrade_pendente_payment_id || (l.upgrade_pendente_em && Date.parse(l.upgrade_pendente_em) >= Date.parse(cut))) return Promise.resolve({ rows: 0 });
      l.upgrade_pendente_plano = plano; l.upgrade_pendente_em = at;
      return Promise.resolve({ rows: 1 });
    },
    release: (id, at) => {
      const l = find(id);
      if (l.upgrade_pendente_em === at && !l.upgrade_pendente_payment_id) { l.upgrade_pendente_em = null; l.upgrade_pendente_plano = null; return Promise.resolve({ rows: 1 }); }
      return Promise.resolve({ rows: 0 });
    },
    savePending: (id, at, f) => {
      w.saved.push({ ...f });
      const l = find(id);
      if (l.upgrade_pendente_em !== at || l.upgrade_pendente_payment_id) return Promise.resolve({ rows: 0 });
      Object.assign(l, f); return Promise.resolve({ rows: 1 });
    },
    clearPending: (id, pid) => {
      Object.assign(find(id), { upgrade_pendente_plano: null, upgrade_pendente_diferenca: null, upgrade_pendente_payment_id: null, upgrade_pendente_invoice_url: null, upgrade_pendente_em: null, upgrade_ultimo_payment_id: pid });
      return Promise.resolve({ rows: 1 });
    },
    updateLink: (id, p) => { Object.assign(find(id), p); return Promise.resolve({ rows: 1 }); },
    updateSubscription: (_id, p) => { w.subPatches.push(p); return Promise.resolve({ rows: 1 }); },
  };
  const call = (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    w.calls.push({ path, method, body: init.body ? JSON.parse(String(init.body)) : null });
    const res = (status: number, json: unknown) => Promise.resolve({ ok: status < 300, status, json: json as any, text: JSON.stringify(json) });
    if (method === "GET" && path === "/subscriptions/sub_1") return res(200, { value: 1341.9, nextDueDate: opts.nextDue === undefined ? "2026-11-20" : opts.nextDue, customer: "cus_1" });
    if (method === "GET" && path.includes("status=PENDING")) return res(200, { data: opts.pending ?? [], hasMore: false });
    if (method === "GET" && path.includes("status=OVERDUE")) return res(200, { data: opts.overdue ?? [], hasMore: false });
    if (method === "PUT") return res(200, {});
    if (method === "POST" && path === "/payments") return res(200, { id: "pay_new", invoiceUrl: "https://asaas.test/i/pay_new" });
    if (method === "DELETE") return res(200, {});
    return res(404, {});
  };
  const run = (action: string, brandId: string, plano?: string, now = NOW) =>
    runAgencyAction({ userId: UID, action, brandId, plano }, { store, call, now: () => now });
  return { w, run };
}

Deno.test("P145 a) decideProration sem maxDays: vencimento a 52 dias → daysLeft 30, valor 447,30 (inalterado)", () => {
  const d = decideProration({ delta: 447.3, nextDueDate: plus(52), pendingPayments: [], today: TODAY, cycleDays: 30 });
  assertEquals([d.daysLeft, d.proRataValue, d.reason], [30, 447.3, "charged"]);
});

Deno.test("P145 b) decideProration com maxDays 120: 52 → 52 dias / 775,32; 31 → 31; 200 → 120", () => {
  const at = (n: number) => decideProration({ delta: 447.3, nextDueDate: plus(n), pendingPayments: [], today: TODAY, cycleDays: 30, maxDays: 120 });
  const d52 = at(52);
  assertEquals([d52.daysLeft, d52.proRataValue], [52, 775.32]);
  assertEquals(at(31).daysLeft, 31);
  assertEquals(at(200).daysLeft, 120);
});

Deno.test("P145 c) decideAgencyIncrease: vencimento a 52 dias → charge de 52 dias, 775,32, vence hoje+3", () => {
  assertEquals([AGENCY_CYCLE_DAYS, AGENCY_MAX_PRORATION_DAYS], [30, 120]);
  const d = decideAgencyIncrease({ delta: 447.3, nextDueDate: plus(52), pending: [], overdue: [], today: NOW });
  assertEquals(d, { kind: "charge", value: 775.32, daysLeft: 52, dueDate: plus(3), referenceDue: plus(52) } as never);
});

Deno.test("P145 d) janelas curtas inalteradas: 2 dias → imediato (short_window); 3 a 30 dias → mesmos valores de antes", () => {
  const two = decideAgencyIncrease({ delta: 447.3, nextDueDate: plus(2), pending: [], overdue: [], today: NOW });
  assertEquals([two.kind, (two as any).reason], ["immediate", "short_window"]);
  for (let n = 3; n <= 30; n++) {
    const d = decideAgencyIncrease({ delta: 447.3, nextDueDate: plus(n), pending: [], overdue: [], today: NOW }) as any;
    const old = decideProration({ delta: 447.3, nextDueDate: plus(n), pendingPayments: [], today: NOW, cycleDays: 30 });
    assertEquals([d.kind, d.daysLeft, d.value], ["charge", old.daysLeft, old.proRataValue], `n=${n}`);
  }
});

Deno.test("P145 e) add_brand com próximo vencimento a 52 dias: POST de 775,32 com 52 dia(s) e pendência 775,32", async () => {
  const { w, run } = world({
    nextDue: plus(52),
    links: [
      { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
      { id: "L-C", brand_id: C, plano: "presenca", status: "ativo" },
      { id: "L-E", brand_id: E, plano: "presenca", status: "ativo" },
      { id: "L-B", brand_id: B, plano: null, status: "ativo" },
    ] as Link[],
  });
  const r = await run("add_brand", B, "presenca");
  assertEquals([r.status, r.body.mode, r.body.diferenca], [200, "pending_payment", 775.32]);
  const post = w.calls.find((c) => c.method === "POST" && c.path === "/payments")!;
  assertEquals(post.body.value, 775.32);
  assert(String(post.body.description).includes("(52 dia(s) restantes do ciclo)"), post.body.description);
  assertEquals(w.saved.at(-1)?.upgrade_pendente_diferenca, 775.32);
});
