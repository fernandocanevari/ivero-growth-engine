// P69 — agency-manage-brand: inclusão/aumento só depois do pagamento. Supabase e Asaas em memória.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AGENCY_MIN_DAYS_LEFT, decideAgencyIncrease, runAgencyAction, type AgencyStore, type LinkRow } from "./flow.ts";
import { MSG_MENSALIDADE_VENCIDA, MSG_NAO_CALCULADO, MSG_PEDIDO_EM_ANDAMENTO, MSG_COBRANCA_NAO_GERADA, MSG_PEDIDO_NAO_REGISTRADO, MSG_ASSINATURA_NAO_ATUALIZADA } from "./messages.ts";
import { UPGRADE_REF_RE } from "../asaas-webhook/upgrade-payment.ts";
import { isAgencyUpgradeRef } from "../asaas-webhook/agency-upgrade-payment.ts";

const UID = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SUBROW = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const NOW = new Date("2026-11-10T15:00:00Z"); // 12:00 Brasília, dia 10/11

type Link = LinkRow & Record<string, unknown>;
function world(opts: { nextDue?: string | null; pending?: unknown[]; overdue?: unknown[]; customer?: string | null; links?: Link[] } = {}) {
  const w = {
    links: (opts.links ?? [
      { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
      { id: "L-B", brand_id: B, plano: null, status: "ativo" },
    ]) as Link[],
    sub: { id: SUBROW, status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", asaas_customer_id: opts.customer === undefined ? "cus_1" : opts.customer },
    subPatches: [] as Record<string, unknown>[],
    calls: [] as { path: string; method: string; body: any }[],
    putStatus: 200, postStatus: 200, deleteStatus: 200, lookupFail: false, getSubFail: false,
    failSave: false, failLinkUpdate: false,
  };
  const find = (id: string) => w.links.find((l) => l.id === id)!;
  const store: AgencyStore = {
    accountType: () => Promise.resolve("agency"),
    subscription: () => Promise.resolve(w.sub as never),
    links: () => Promise.resolve(w.links.map((l) => ({ ...l }))),
    clearStale: (_u, cut) => {
      let n = 0;
      for (const l of w.links) if (!l.upgrade_pendente_payment_id && l.upgrade_pendente_em && Date.parse(l.upgrade_pendente_em) < Date.parse(cut)) { l.upgrade_pendente_em = null; l.upgrade_pendente_plano = null; n++; }
      return Promise.resolve({ rows: n });
    },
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
      if (w.failSave) return Promise.resolve({ error: "db down", rows: 0 });
      const l = find(id);
      if (l.upgrade_pendente_em !== at || l.upgrade_pendente_payment_id) return Promise.resolve({ rows: 0 });
      Object.assign(l, f); return Promise.resolve({ rows: 1 });
    },
    clearPending: (id, pid) => {
      Object.assign(find(id), { upgrade_pendente_plano: null, upgrade_pendente_diferenca: null, upgrade_pendente_payment_id: null, upgrade_pendente_invoice_url: null, upgrade_pendente_em: null, upgrade_ultimo_payment_id: pid });
      return Promise.resolve({ rows: 1 });
    },
    updateLink: (id, p) => {
      if (w.failLinkUpdate) return Promise.resolve({ error: "db down", rows: 0 });
      Object.assign(find(id), p); return Promise.resolve({ rows: 1 });
    },
    updateSubscription: (_id, p) => { w.subPatches.push(p); return Promise.resolve({ rows: 1 }); },
  };
  const call = (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    w.calls.push({ path, method, body: init.body ? JSON.parse(String(init.body)) : null });
    const res = (status: number, json: unknown) => Promise.resolve({ ok: status < 300, status, json: json as any, text: JSON.stringify(json) });
    if (method === "GET" && path === "/subscriptions/sub_1") return w.getSubFail ? res(500, {}) : res(200, { value: 497, nextDueDate: opts.nextDue === undefined ? "2026-11-20" : opts.nextDue, customer: opts.customer === undefined ? "cus_1" : opts.customer });
    if (method === "GET" && path.includes("status=PENDING")) return w.lookupFail ? res(500, {}) : res(200, { data: opts.pending ?? [], hasMore: false });
    if (method === "GET" && path.includes("status=OVERDUE")) return w.lookupFail ? res(500, {}) : res(200, { data: opts.overdue ?? [], hasMore: false });
    if (method === "PUT") return res(w.putStatus, {});
    if (method === "POST" && path === "/payments") return w.postStatus < 300 ? res(200, { id: "pay_new", invoiceUrl: "https://asaas.test/i/pay_new" }) : res(w.postStatus, {});
    if (method === "DELETE") return res(w.deleteStatus, {});
    return res(404, {});
  };
  const run = (action: string, brandId: string, plano?: string, now = NOW) =>
    runAgencyAction({ userId: UID, action, brandId, plano }, { store, call, now: () => now });
  const methods = () => w.calls.map((c) => c.method);
  return { w, run, methods };
}
const linkB = (w: ReturnType<typeof world>["w"]) => w.links.find((l) => l.id === "L-B")!;

Deno.test("P69 1) add_brand happy path: cobrança CREDIT_CARD, vence hoje+3 (Brasília), pendência salva, sem PUT, nada mais muda", async () => {
  const { w, run, methods } = world();
  const r = await run("add_brand", B, "presenca");
  assertEquals(r.status, 200);
  assertEquals(r.body.mode, "pending_payment");
  assertEquals(r.body.dueDate, "2026-11-13");
  assertEquals(r.body.diferenca, 165.67);
  assertEquals(r.body.invoiceUrl, "https://asaas.test/i/pay_new");
  const post = w.calls.find((c) => c.method === "POST")!;
  assertEquals(post.body.billingType, "CREDIT_CARD");
  assertEquals(post.body.dueDate, "2026-11-13");
  assert(/^prorata:dddddddd-dddd-4ddd-8ddd-dddddddddddd:agency:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb:\d+$/.test(post.body.externalReference));
  assertEquals(UPGRADE_REF_RE.test(post.body.externalReference), false);
  assertEquals(isAgencyUpgradeRef(post.body.externalReference), true);
  assertEquals(post.body.description, "Ivero — marca adicionada à agência (10 dia(s) restantes do ciclo)");
  assertEquals(methods().includes("PUT"), false);
  const b = linkB(w);
  assertEquals([b.plano, b.status, b.upgrade_pendente_plano, b.upgrade_pendente_payment_id, b.upgrade_pendente_diferenca], [null, "ativo", "presenca", "pay_new", 165.67]);
  assertEquals(w.subPatches.length, 0);
});

for (const [name, opts, setup, reason, msg] of [
  ["mensalidade vencida", { overdue: [{ status: "OVERDUE", dueDate: "2026-11-05" }] }, null, "mensalidade_vencida", MSG_MENSALIDADE_VENCIDA],
  ["sem próximo vencimento", { nextDue: null }, null, "no_next_due", MSG_NAO_CALCULADO],
  ["consulta falhou", {}, "lookupFail", "pending_lookup_failed", MSG_NAO_CALCULADO],
  ["sem cliente", { customer: null }, null, "missing_customer", MSG_NAO_CALCULADO],
] as const) {
  Deno.test(`P69 2) bloqueado: ${name} → sem PUT, sem cobrança, sem gravação`, async () => {
    const { w, run, methods } = world({ ...opts } as never);
    if (setup) (w as any)[setup] = true;
    const r = await run("add_brand", B, "presenca");
    assertEquals(r.status, 200);
    assertEquals([r.body.ok, r.body.reason, r.body.message], [false, reason, msg]);
    assertEquals(methods().filter((m) => m !== "GET"), []);
    assertEquals(linkB(w).upgrade_pendente_em ?? null, null);
    assertEquals(w.subPatches.length, 0);
  });
}

Deno.test("P69 2) mensalidade futura PENDING (5 dias) não bloqueia: proporcional de 5 dias", async () => {
  const { w, run } = world({ nextDue: "2026-12-15", pending: [{ status: "PENDING", dueDate: "2026-11-15" }] });
  const r = await run("add_brand", B, "presenca");
  assertEquals(r.body.mode, "pending_payment");
  assertEquals(r.body.diferenca, 82.83);
  assertEquals(w.calls.find((c) => c.method === "POST")!.body.description, "Ivero — marca adicionada à agência (5 dia(s) restantes do ciclo)");
});

Deno.test("P69 2) exatamente 3 dias → cobrança; exatamente 2 dias → entra na hora", async () => {
  assertEquals(AGENCY_MIN_DAYS_LEFT, 3);
  assertEquals((await world({ nextDue: "2026-11-13" }).run("add_brand", B, "presenca")).body.mode, "pending_payment");
  assertEquals((await world({ nextDue: "2026-11-12" }).run("add_brand", B, "presenca")).body.mode, "included_now");
});

for (const [name, opts] of [
  ["2 dias", { nextDue: "2026-11-12" }], ["1 dia", { nextDue: "2026-11-11" }], ["0 dias", { nextDue: "2026-11-10" }],
  ["mensalidade PENDING vencendo hoje", { nextDue: "2026-12-10", pending: [{ status: "PENDING", dueDate: "2026-11-10" }] }],
] as const) {
  Deno.test(`P69 2a) imediato (${name}): PUT com total do banco ANTES, depois marca + assinatura; sem cobrança/pendência`, async () => {
    const { w, run, methods } = world(opts as never);
    const r = await run("add_brand", B, "presenca");
    assertEquals([r.status, r.body.mode], [200, "included_now"]);
    const put = w.calls.find((c) => c.method === "PUT")!;
    assertEquals(put.body, { value: 994, updatePendingPayments: true, description: "Ivero — Agência (2 marcas)" });
    assertEquals(methods().includes("POST"), false);
    const b = linkB(w);
    assertEquals([b.plano, b.status, b.upgrade_pendente_em ?? null], ["presenca", "ativo", null]);
    assertEquals(w.subPatches, [{ plano: "presenca", valor_consolidado: 994, desconto_volume_pct: 0 }]);
  });
}

Deno.test("P69 2a) abaixo de R$5 → imediato (decisão)", () => {
  const d = decideAgencyIncrease({ delta: 40, nextDueDate: "2026-11-13", pending: [], overdue: [], today: NOW });
  assertEquals(d.kind, "immediate");
});

Deno.test("P69 2a) imediato: PUT falhou → 502 e nada gravado", async () => {
  const { w, run } = world({ nextDue: "2026-11-12" });
  w.putStatus = 500;
  const r = await run("add_brand", B, "presenca");
  assertEquals([r.status, r.body.error], [502, MSG_ASSINATURA_NAO_ATUALIZADA]);
  assertEquals(linkB(w).plano, null);
  assertEquals(w.subPatches.length, 0);
});

Deno.test("P69 2a) imediato: banco falhou depois do PUT → ALERTA e 500", async () => {
  const { w, run } = world({ nextDue: "2026-11-12" });
  w.failLinkUpdate = true;
  const logs: string[] = [];
  const orig = console.error; console.error = (...a: unknown[]) => { logs.push(a.join(" ")); };
  try {
    const r = await run("add_brand", B, "presenca");
    assertEquals(r.status, 500);
  } finally { console.error = orig; }
  assert(logs.some((l) => l.includes("ALERTA agência: marca não gravada após PUT")));
});

Deno.test("P69 2b) vencimento do proporcional: 10 dias → hoje+3; 3 dias → véspera da mensalidade; nunca no dia ou depois", () => {
  const ten = decideAgencyIncrease({ delta: 497, nextDueDate: "2026-11-20", pending: [], overdue: [], today: NOW });
  assertEquals(ten.kind === "charge" && ten.dueDate, "2026-11-13");
  for (const [next, expected] of [["2026-11-13", "2026-11-12"], ["2026-11-14", "2026-11-13"], ["2026-12-10", "2026-11-13"]]) {
    const d = decideAgencyIncrease({ delta: 497, nextDueDate: next, pending: [], overdue: [], today: NOW });
    assert(d.kind === "charge");
    assertEquals(d.dueDate, expected);
    assert(d.dueDate < next);
  }
});

Deno.test("P69 3) cobrança não criada libera a reserva; falha ao gravar pendência remove a cobrança e libera", async () => {
  const a = world(); a.w.postStatus = 400;
  const r1 = await a.run("add_brand", B, "presenca");
  assertEquals([r1.status, r1.body.error], [502, MSG_COBRANCA_NAO_GERADA]);
  assertEquals(linkB(a.w).upgrade_pendente_em, null);
  const b = world(); b.w.failSave = true;
  const r2 = await b.run("add_brand", B, "presenca");
  assertEquals([r2.status, r2.body.error], [500, MSG_PEDIDO_NAO_REGISTRADO]);
  assert(b.w.calls.some((c) => c.method === "DELETE" && c.path === "/payments/pay_new"));
  assertEquals(linkB(b.w).upgrade_pendente_em, null);
  assertEquals(b.methods().includes("PUT"), false);
});

Deno.test("P69 4) segundo pedido com um pendente → pedido_em_andamento; reserva vencida é limpa", async () => {
  const links: Link[] = [
    { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
    { id: "L-B", brand_id: B, plano: null, status: "ativo" },
    { id: "L-C", brand_id: C, plano: null, status: "ativo", upgrade_pendente_plano: "presenca", upgrade_pendente_payment_id: "pay_c", upgrade_pendente_em: "2026-11-10T14:00:00Z" },
  ];
  const a = world({ links });
  const r = await a.run("add_brand", B, "presenca");
  assertEquals([r.body.ok, r.body.reason, r.body.message], [false, "pedido_em_andamento", MSG_PEDIDO_EM_ANDAMENTO]);
  assertEquals(a.methods().filter((m) => m !== "GET"), []);
  const stale: Link[] = [links[0], links[1], { ...links[2], upgrade_pendente_payment_id: null, upgrade_pendente_em: "2026-11-10T14:00:00Z" }];
  const b = world({ links: stale });
  const r2 = await b.run("add_brand", B, "presenca");
  assertEquals(r2.body.mode, "pending_payment");
  assertEquals(b.w.links.find((l) => l.id === "L-C")!.upgrade_pendente_em, null);
});

Deno.test("P69 5) 22:30 em Brasília (01:30 UTC do dia seguinte): dia de Brasília no vencimento e nos dias restantes", async () => {
  const { w, run } = world();
  const r = await run("add_brand", B, "presenca", new Date("2026-11-11T01:30:00Z"));
  assertEquals(r.body.dueDate, "2026-11-13");
  assertEquals(w.calls.find((c) => c.method === "POST")!.body.description, "Ivero — marca adicionada à agência (10 dia(s) restantes do ciclo)");
});

Deno.test("P69 8) change_brand_plan: maior → pendente; menor → PUT e banco sem cobrança; mesmo plano → 400", async () => {
  const up = world({ links: [{ id: "L-A", brand_id: A, plano: "presenca", status: "ativo" }, { id: "L-B", brand_id: B, plano: "presenca", status: "ativo" }] });
  const r1 = await up.run("change_brand_plan", B, "influencia");
  assertEquals(r1.body.mode, "pending_payment");
  assertEquals(r1.body.diferenca, 133.33);
  assertEquals(linkB(up.w).plano, "presenca");
  assertEquals(up.methods().includes("PUT"), false);
  const down = world({ links: [{ id: "L-A", brand_id: A, plano: "presenca", status: "ativo" }, { id: "L-B", brand_id: B, plano: "autoridade", status: "ativo" }] });
  const r2 = await down.run("change_brand_plan", B, "presenca");
  assertEquals([r2.status, r2.body.ok], [200, true]);
  assertEquals(down.w.calls.find((c) => c.method === "PUT")!.body.value, 994);
  assertEquals(down.methods().includes("POST"), false);
  assertEquals(linkB(down.w).plano, "autoridade");
  assertEquals([linkB(down.w).plano_agendado, linkB(down.w).plano_agendado_em], ["presenca", "2026-11-20"]);
  assertEquals(r2.body.mode, "lowered_scheduled");
  assertEquals(down.w.subPatches, [{ valor_consolidado: 994, desconto_volume_pct: 0 }]);
  const same = world({ links: [{ id: "L-A", brand_id: A, plano: "presenca", status: "ativo" }, { id: "L-B", brand_id: B, plano: "presenca", status: "ativo" }] });
  assertEquals((await same.run("change_brand_plan", B, "presenca")).status, 400);
});

Deno.test("P69 9) remove_brand com pedido pendente remove a cobrança antes do PUT", async () => {
  const { w, run, methods } = world({ links: [
    { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
    { id: "L-B", brand_id: B, plano: "presenca", status: "ativo", upgrade_pendente_plano: "autoridade", upgrade_pendente_payment_id: "pay_b", upgrade_pendente_em: "2026-11-10T14:00:00Z" },
  ] });
  const r = await run("remove_brand", B);
  assertEquals(r.status, 200);
  const m = methods().filter((x) => x !== "GET");
  assertEquals(m, ["DELETE", "PUT"]);
  assertEquals(w.calls.find((c) => c.method === "DELETE")!.path, "/payments/pay_b");
  const b = linkB(w);
  assertEquals([b.status, b.upgrade_pendente_payment_id, b.upgrade_ultimo_payment_id], ["ativo", null, "pay_b"]);
  assertEquals(b.saida_agendada_em, "2026-11-20");
  assertEquals(r.body.mode, "scheduled");
});

Deno.test("P69 B4) quote inclui a marca pedida no 'depois'", async () => {
  const r = await world().run("quote", B, "presenca");
  assertEquals((r.body.after as { total: number }).total, 994);
  assertEquals((r.body.before as { total: number }).total, 497);
});

Deno.test("P69 B5) mensagens sem 'multa' nem vocabulário de aviação", () => {
  for (const m of [MSG_MENSALIDADE_VENCIDA, MSG_NAO_CALCULADO, MSG_PEDIDO_EM_ANDAMENTO]) {
    assert(!/multa|bordo|voo/i.test(m));
  }
  assertEquals(MSG_PEDIDO_EM_ANDAMENTO, "Já existe uma marca aguardando pagamento. Pague a cobrança em aberto ou aguarde ela vencer para incluir outra.");
});

Deno.test("P69c) assinatura de agência marcada 'anual' ainda é precificada no mensal (Presença 497) e o log traz cycleDays 30", async () => {
  const { w, run } = world();
  (w.sub as Record<string, unknown>).ciclo_contratado = "anual";
  const logs: string[] = [];
  const orig = console.log; console.log = (...a: unknown[]) => { logs.push(a.join(" ")); };
  const origWarn = console.warn; console.warn = () => {};
  let r;
  try { r = await run("add_brand", B, "presenca"); } finally { console.log = orig; console.warn = origWarn; }
  assertEquals([r.status, r.body.mode], [200, "pending_payment"]);
  assertEquals(r.body.diferenca, 165.67); // 497 × 10 ÷ 30, não 397
  const line = logs.find((l) => l.startsWith("agency proration diagnostic:"))!;
  const d = JSON.parse(line.slice("agency proration diagnostic:".length));
  assertEquals([d.before, d.after, d.delta, d.cycleDays, d.ciclo], [497, 994, 497, 30, "mensal"]);
});

// P86 — descrição da cobrança: reativação diz "reativada"; demais textos inalterados.
const removedLinks = (): Link[] => [
  { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
  { id: "L-B", brand_id: B, plano: "presenca", status: "removido" },
];
Deno.test("P86 a) reativação paga: descrição 'marca reativada', valor/vencimento/ref iguais a uma marca nova", async () => {
  const re = world({ links: removedLinks() });
  const r = await re.run("add_brand", B, "influencia");
  const fresh = world();
  const rf = await fresh.run("add_brand", B, "influencia");
  assertEquals([r.status, r.body.mode], [200, "pending_payment"]);
  const post = re.w.calls.find((c) => c.method === "POST")!;
  const postF = fresh.w.calls.find((c) => c.method === "POST")!;
  assertEquals(post.body.description, "Ivero — marca reativada na agência (10 dia(s) restantes do ciclo)");
  assertEquals([post.body.value, post.body.dueDate, post.body.externalReference, post.body.billingType], [postF.body.value, postF.body.dueDate, postF.body.externalReference, postF.body.billingType]);
  assertEquals(r.body.diferenca, rf.body.diferenca);
  assertEquals(re.methods().includes("PUT"), false);
  const b = linkB(re.w);
  assertEquals([b.plano, b.status, b.upgrade_pendente_plano, b.upgrade_pendente_payment_id, b.upgrade_pendente_diferenca], ["presenca", "removido", "influencia", "pay_new", rf.body.diferenca]);
});
Deno.test("P86 b) marca ativa sem plano: descrição continua 'marca adicionada'", async () => {
  const { w, run } = world();
  await run("add_brand", B, "presenca");
  assertEquals(w.calls.find((c) => c.method === "POST")!.body.description, "Ivero — marca adicionada à agência (10 dia(s) restantes do ciclo)");
});
Deno.test("P86 c) change_brand_plan maior: descrição continua 'plano maior'", async () => {
  const { w, run } = world({ links: [{ id: "L-A", brand_id: A, plano: "presenca", status: "ativo" }, { id: "L-B", brand_id: B, plano: "presenca", status: "ativo" }] });
  const r = await run("change_brand_plan", B, "influencia");
  assertEquals(r.body.mode, "pending_payment");
  assertEquals(w.calls.find((c) => c.method === "POST")!.body.description, "Ivero — plano maior para marca da agência (10 dia(s) restantes do ciclo)");
});
Deno.test("P86 d) reativação nos últimos dias: included_now, sem POST /payments", async () => {
  const { w, run, methods } = world({ nextDue: "2026-11-12", links: removedLinks() });
  const r = await run("add_brand", B, "influencia");
  assertEquals([r.status, r.body.mode], [200, "included_now"]);
  assertEquals(methods().includes("POST"), false);
  assertEquals(w.calls.some((c) => c.path === "/payments"), false);
});
