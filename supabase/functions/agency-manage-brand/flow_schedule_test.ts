import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { runAgencyAction, CLEAR_AGENCY_PENDING, type AgencyStore, type LinkRow } from "./flow.ts";
import { handleAgencyUpgradePayment, type AgencyWebhookStore } from "../asaas-webhook/agency-upgrade-payment.ts";
import { MSG_ASSINATURA_NAO_ATUALIZADA, BLOCK_MESSAGES } from "./messages.ts";

export const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOW = new Date("2026-11-10T15:00:00Z");
type TestLink = LinkRow & { agency_user_id: string; removed_at?: string | null; upgrade_pendente_diferenca?: number | null };
export function scheduleWorld(options: { pending?: unknown[]; overdue?: unknown[]; nextDue?: string | null; links?: Partial<TestLink>[] } = {}) {
  const w = {
    links: (options.links ?? [{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: "autoridade" }])
      .map((l, i) => ({ id: `L${i}`, agency_user_id: "agency", status: "ativo", ...l })) as TestLink[],
    sub: { id: "local-sub", status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", asaas_customer_id: "cus_1" },
    calls: [] as { path: string; method: string; body: Record<string, unknown> | null }[],
    writes: [] as { kind: string; id: string; patch: Record<string, unknown> }[],
    subPatches: [] as Record<string, unknown>[],
    providerValue: 1994, putStatus: 200, lookupFail: false,
  };
  const find = (id: string) => {
    const l = w.links.find((x) => x.id === id);
    if (!l) throw new Error("unknown link");
    return l;
  };
  const update = (id: string, patch: Record<string, unknown>) => {
    w.writes.push({ kind: "link", id, patch });
    const l = find(id);
    Object.assign(l, patch);
    // Fake the existing validate_agency_brand trigger; not a real DB assertion.
    if (l.status === "ativo") l.removed_at = null;
    else if (!l.removed_at) l.removed_at = NOW.toISOString();
    return Promise.resolve({ rows: 1 });
  };
  const updateSub = (id: string, patch: Record<string, unknown>) => {
    w.writes.push({ kind: "sub", id, patch }); w.subPatches.push(patch);
    return Promise.resolve({ rows: 1 });
  };
  const store: AgencyStore = {
    accountType: () => Promise.resolve("agency"), subscription: () => Promise.resolve(w.sub),
    links: () => Promise.resolve(w.links.map((l) => ({ ...l }))),
    clearStale: () => Promise.resolve({ rows: 0 }),
    reserve: (id, plano, at) => update(id, { upgrade_pendente_plano: plano, upgrade_pendente_em: at }),
    release: (id) => update(id, CLEAR_AGENCY_PENDING),
    savePending: (id, _at, patch) => update(id, patch),
    clearPending: (id, pid) => update(id, { ...CLEAR_AGENCY_PENDING, upgrade_ultimo_payment_id: pid }),
    updateLink: update, updateSubscription: updateSub,
  };
  const call = (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : null;
    w.calls.push({ path, method, body });
    const response = (status: number, json: Record<string, unknown>) => Promise.resolve({ ok: status < 300, status, json, text: JSON.stringify(json) });
    if (method === "PUT") {
      if (w.putStatus < 300) w.providerValue = Number(body.value);
      return response(w.putStatus, {});
    }
    if (method === "POST") return response(200, { id: "pay_new", invoiceUrl: "https://asaas.test/pay_new" });
    if (method === "DELETE") return response(200, {});
    if (path.includes("status=PENDING")) return response(w.lookupFail ? 503 : 200, { data: options.pending ?? [], hasMore: false });
    if (path.includes("status=OVERDUE")) return response(w.lookupFail ? 503 : 200, { data: options.overdue ?? [], hasMore: false });
    return response(200, { value: w.providerValue, nextDueDate: options.nextDue === undefined ? "2026-11-20" : options.nextDue, customer: "cus_1" });
  };
  const webhookStore: AgencyWebhookStore = {
    findPending: (pid) => Promise.resolve({ data: w.links.find((l) => l.upgrade_pendente_payment_id === pid) as never ?? null }),
    activeLinks: () => Promise.resolve(w.links.filter((l) => l.status === "ativo")),
    subscription: () => Promise.resolve(w.sub),
    updateLinkIfPending: (id, pid, patch) => find(id).upgrade_pendente_payment_id === pid ? update(id, patch) : Promise.resolve({ rows: 0 }),
    updateSubscription: updateSub,
  };
  const run = (action: string, brandId = B, plano?: string) => runAgencyAction({ userId: "agency", action, brandId, plano }, { store, call, now: () => NOW });
  return { w, run, webhookStore, call };
}

Deno.test("P78 B1: paid removal changes next value only, retaining active plan until due date", async () => {
  const { w, run } = scheduleWorld();
  const r = await run("remove_brand");
  assertEquals([r.status, r.body.mode, r.body.saidaEm], [200, "scheduled", "2026-11-20"]);
  assertEquals([w.links[1].status, w.links[1].plano, w.links[1].saida_agendada_em], ["ativo", "autoridade", "2026-11-20"]);
  assertEquals(w.calls.find((c) => c.method === "PUT")?.body, { value: 497, updatePendingPayments: true, description: "Ivero — Agência (1 marca)" });
  assertEquals(w.subPatches, [{ valor_consolidado: 497, desconto_volume_pct: 0 }]);
  assertEquals(w.writes[0].patch, { saida_agendada_em: "2026-11-20", plano_agendado: null, plano_agendado_em: null });
});
Deno.test("P78 B2: repeated removal is already scheduled without provider calls or writes", async () => {
  const { w, run } = scheduleWorld();
  await run("remove_brand"); w.calls.length = 0; w.writes.length = 0;
  const r = await run("remove_brand");
  assertEquals([r.body.mode, r.body.already, r.body.saidaEm], ["scheduled", true, "2026-11-20"]);
  assertEquals(w.calls, []); assertEquals(w.writes, []);
});
for (const [name, options] of [
  ["unpaid", { pending: [{ status: "PENDING", dueDate: "2026-11-10" }] }],
  ["overdue", { overdue: [{ status: "OVERDUE", dueDate: "2026-11-01" }] }],
  ["unknown due", { nextDue: null }],
] as const) {
  Deno.test(`P78 B3: ${name} removal keeps immediate fallback`, async () => {
    const { w, run } = scheduleWorld(options);
    const r = await run("remove_brand");
    assertEquals(r.status, 200); assertEquals(r.body.mode, undefined);
    assertEquals(w.links[1].status, "removido"); assertEquals(w.links[1].saida_agendada_em, undefined);
    assertEquals(w.subPatches, [{ plano: "presenca", valor_consolidado: 497, desconto_volume_pct: 0 }]);
  });
  Deno.test(`P78 B4: ${name} downgrade keeps immediate lower plan`, async () => {
    const { w, run } = scheduleWorld(options);
    const r = await run("change_brand_plan", B, "presenca");
    assertEquals(r.body.mode, "lowered"); assertEquals(w.links[1].plano, "presenca");
    assertEquals(w.links[1].plano_agendado, undefined);
    assertEquals(w.subPatches, [{ plano: "presenca", valor_consolidado: 994, desconto_volume_pct: 0 }]);
  });
}
Deno.test("P78 B3: uncontracted brand removes immediately; inactive subscription stays 409", async () => {
  const { w, run } = scheduleWorld({ links: [{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: null }] });
  assertEquals((await run("remove_brand")).status, 200); assertEquals(w.links[1].status, "removido");
  for (const action of ["remove_brand", "change_brand_plan", "keep_brand", "add_brand"]) {
    const x = scheduleWorld(); x.w.sub.status = "cancelado";
    assertEquals((await x.run(action, B, "presenca")).body.error, "sem_assinatura_ativa");
    assertEquals(x.w.calls, []); assertEquals(x.w.writes, []);
  }
});
Deno.test("P78 B4: paid downgrade schedules Presença but keeps Autoridade and subscription label", async () => {
  const { w, run } = scheduleWorld();
  const r = await run("change_brand_plan", B, "presenca");
  assertEquals([r.body.mode, r.body.plano, r.body.planoAgendado, r.body.efetivoEm], ["lowered_scheduled", "autoridade", "presenca", "2026-11-20"]);
  assertEquals([w.links[1].plano, w.links[1].plano_agendado, w.links[1].plano_agendado_em], ["autoridade", "presenca", "2026-11-20"]);
  assertEquals(w.calls.find((c) => c.method === "PUT")?.body?.value, 994);
  assertEquals(w.subPatches, [{ valor_consolidado: 994, desconto_volume_pct: 0 }]);
});
Deno.test("P78 B5: departure and scheduled-plan blocks, exact messages, identical schedule is idempotent", async () => {
  const x = scheduleWorld(); x.w.links[1].saida_agendada_em = "2026-11-20";
  const leaving = await x.run("change_brand_plan", B, "presenca");
  assertEquals([leaving.body.reason, leaving.body.message], ["marca_saindo", "Esta marca já está marcada para sair no fim do ciclo. Se quiser ficar com ela, use “Manter marca”."]);
  assertEquals((await x.run("add_brand", B, "presenca")).status, 400);
  const y = scheduleWorld(); y.w.links[1].plano_agendado = "presenca"; y.w.links[1].plano_agendado_em = "2026-11-20";
  const blocked = await y.run("change_brand_plan", B, "influencia");
  assertEquals([blocked.body.reason, blocked.body.message], ["mudanca_agendada", "Esta marca já tem uma mudança de plano marcada para o fim do ciclo. Use “Manter marca” para desfazê-la e depois escolha o novo plano."]);
  assertEquals(blocked.body.message, BLOCK_MESSAGES.mudanca_agendada);
  const same = await y.run("change_brand_plan", B, "presenca");
  assertEquals([same.body.mode, same.body.already, same.body.plano], ["lowered_scheduled", true, "autoridade"]);
  assertEquals(y.w.calls, []); assertEquals(y.w.writes, []);
});
Deno.test("P78 B6: keep departing or lower-plan brand restores current price without charge", async () => {
  for (const schedule of [{ saida_agendada_em: "2026-11-20" }, { plano_agendado: "presenca", plano_agendado_em: "2026-11-20" }]) {
    const { w, run } = scheduleWorld(); Object.assign(w.links[1], schedule);
    const r = await run("keep_brand");
    assertEquals(r.body.mode, "kept");
    assertEquals(w.calls.map((c) => c.method), ["PUT"]);
    assertEquals(w.calls[0].body?.value, 1994);
    assertEquals([w.links[1].saida_agendada_em, w.links[1].plano_agendado, w.links[1].plano_agendado_em], [null, null, null]);
    assertEquals([w.links[1].status, w.links[1].plano], ["ativo", "autoridade"]);
    assertEquals(w.subPatches, [{ valor_consolidado: 1994, desconto_volume_pct: 0 }]);
  }
});
Deno.test("P78 B6: nothing scheduled -> 400; failed keep PUT -> 502, nothing written", async () => {
  const x = scheduleWorld();
  assertEquals((await x.run("keep_brand")).body.error, "Não há nada agendado para esta marca.");
  assertEquals(x.w.calls, []);
  x.w.links[1].saida_agendada_em = "2026-11-20"; x.w.putStatus = 503;
  const r = await x.run("keep_brand");
  assertEquals([r.status, r.body.error], [502, MSG_ASSINATURA_NAO_ATUALIZADA]);
  assertEquals(x.w.writes, []); assertEquals(x.w.links[1].saida_agendada_em, "2026-11-20");
});
Deno.test("P78 B7: minimum one next-cycle brand blocks removing last nondeparting brand", async () => {
  const { w, run } = scheduleWorld(); w.links[0].saida_agendada_em = "2026-11-20";
  const r = await run("remove_brand");
  assertEquals(r.status, 400); assertEquals(r.body.error, "A agência precisa manter ao menos 1 marca. Para encerrar, cancele a assinatura.");
  assertEquals(w.calls, []); assertEquals(w.writes, []);
});
Deno.test("P78 B8: quote and addition exclude a departing brand from before and keep access label", async () => {
  const { w, run } = scheduleWorld({ links: [{ brand_id: A, plano: "autoridade", saida_agendada_em: "2026-11-20" }, { brand_id: B, plano: "presenca" }, { brand_id: C, plano: null }] });
  const quote = await run("quote", C, "presenca");
  assertEquals((quote.body.before as { total: number }).total, 497);
  assertEquals((quote.body.after as { total: number }).total, 994);
  const r = await run("add_brand", C, "presenca");
  assertEquals([r.body.mode, r.body.diferenca], ["pending_payment", 82.63]);
  assertEquals(w.subPatches, []);
  const short = scheduleWorld({ nextDue: "2026-11-12", links: w.links });
  short.w.links[2].upgrade_pendente_payment_id = null; short.w.links[2].upgrade_pendente_em = null;
  assertEquals((await short.run("add_brand", C, "presenca")).body.mode, "included_now");
  assertEquals(short.w.subPatches, [{ plano: "autoridade", valor_consolidado: 994, desconto_volume_pct: 0 }]);
});
Deno.test("P78 B9: removed brand reactivation charges proportionally and paid webhook restores same brand_id", async () => {
  const { w, run, webhookStore, call } = scheduleWorld({ links: [{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: "autoridade", status: "removido", removed_at: "2026-11-01T00:00:00Z" }] });
  const r = await run("add_brand", B, "presenca");
  assertEquals([r.body.mode, r.body.diferenca], ["pending_payment", 165.67]);
  assertEquals([w.links[1].status, w.links[1].plano], ["removido", "autoridade"]);
  assertEquals(w.calls.find((c) => c.method === "POST")?.body?.billingType, "CREDIT_CARD");
  const promoted = await handleAgencyUpgradePayment(webhookStore, call, "PAYMENT_CONFIRMED", "pay_new");
  assertEquals(promoted?.status, 200);
  assertEquals([w.links[1].brand_id, w.links[1].status, w.links[1].plano, w.links[1].removed_at, w.links[1].upgrade_pendente_payment_id], [B, "ativo", "presenca", null, null]);
  assertEquals(w.links.length, 2);
  assert(!w.calls.some((c) => c.method === "DELETE"));
  assertEquals(w.subPatches, [{ plano: "presenca", valor_consolidado: 994, desconto_volume_pct: 0 }]);
});
Deno.test("P78 B: removing a lower-plan scheduled brand replaces schedule and reads earliest pending due", async () => {
  const { w, run } = scheduleWorld({ nextDue: "2026-12-20", pending: [{ status: "PENDING", dueDate: "2026-11-20" }] });
  Object.assign(w.links[1], { plano_agendado: "presenca", plano_agendado_em: "2026-11-20", upgrade_pendente_payment_id: "pay_old", upgrade_pendente_em: NOW.toISOString() });
  const r = await run("remove_brand");
  assertEquals(r.body.saidaEm, "2026-11-20");
  assertEquals([w.links[1].plano_agendado, w.links[1].plano_agendado_em], [null, null]);
  assertEquals(w.calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path]), [["DELETE", "/payments/pay_old"], ["PUT", "/subscriptions/sub_1"]]);
  assertEquals(w.links[1].upgrade_pendente_payment_id, null);
});Deno.test("P128: quote returns current over all contracted brands, before/after unchanged", async () => {
  const { run } = scheduleWorld({ links: [{ brand_id: A, plano: "autoridade", saida_agendada_em: "2026-11-20" }, { brand_id: B, plano: "presenca" }, { brand_id: C, plano: null }] });
  const quote = await run("quote", C, "presenca");
  assertEquals((quote.body.before as { total: number }).total, 497);
  assertEquals((quote.body.after as { total: number }).total, 994);
  assertEquals((quote.body.current as { total: number }).total, 1994);
  const plain = scheduleWorld({ links: [{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: "autoridade" }] });
  const q2 = await plain.run("quote", B);
  assertEquals(q2.body.current, q2.body.before);
});
Deno.test("P131: inclusion charge is the same with or without a scheduled exit", async () => {
  const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const mk = (exit: boolean) => scheduleWorld({ nextDue: "2026-12-10", links: [
    { brand_id: A, plano: "influencia" }, { brand_id: B, plano: "influencia" },
    { brand_id: C, plano: "presenca", saida_agendada_em: exit ? "2026-12-10" : null }, { brand_id: D, plano: null }] });
  const withExit = mk(true);
  const quote = await withExit.run("quote", D, "presenca");
  assertEquals((quote.body.before as { total: number }).total, 1794);
  assertEquals((quote.body.after as { total: number }).total, 2061.9);
  const r1 = await withExit.run("add_brand", D, "presenca");
  assertEquals([r1.body.mode, r1.body.diferenca], ["pending_payment", 447.3]);
  const r2 = await mk(false).run("add_brand", D, "presenca");
  assertEquals([r2.body.mode, r2.body.diferenca], ["pending_payment", 447.3]);
});
Deno.test("P131: charge does not depend on the order of remove and include", async () => {
  const ids = Array.from({ length: 8 }, (_, i) => `${i}${i}${i}${i}${i}${i}${i}${i}-0000-4000-8000-00000000000${i}`);
  const mk = (leaving: number) => scheduleWorld({ nextDue: "2026-12-10", links: ids.map((id, i) => ({
    brand_id: id, plano: i < 7 ? "presenca" : null, saida_agendada_em: i < leaving ? "2026-12-10" : null })) });
  const a = await mk(0).run("add_brand", ids[7], "presenca");
  const b = await mk(5).run("add_brand", ids[7], "presenca");
  assertEquals([a.body.mode, a.body.diferenca], ["pending_payment", 447.3]);
  assertEquals(b.body.diferenca, a.body.diferenca);
});

Deno.test("P137: overdue monthly (inadimplente) blocks every action with the right message and touches nothing", async () => {
  for (const action of ["add_brand", "change_brand_plan", "remove_brand", "keep_brand"]) {
    const { w, run } = scheduleWorld(); w.sub.status = "inadimplente";
    const reason = action === "add_brand" || action === "change_brand_plan" ? "mensalidade_vencida" : "mensalidade_vencida_ajuste";
    const r = await run(action, B, "presenca");
    assertEquals(r.status, 200);
    assertEquals(r.body.ok, false);
    assertEquals(r.body.reason, reason);
    assertEquals(r.body.message, BLOCK_MESSAGES[reason]);
    assertEquals(w.calls, []); assertEquals(w.writes, []);
  }
  const reactivation = scheduleWorld({ links: [{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: "autoridade", status: "removido", removed_at: "2026-11-01T00:00:00Z" }] });
  reactivation.w.sub.status = "inadimplente";
  const r = await reactivation.run("add_brand", B, "presenca");
  assertEquals([r.status, r.body.ok, r.body.reason, r.body.message], [200, false, "mensalidade_vencida", BLOCK_MESSAGES.mensalidade_vencida]);
  assertEquals(reactivation.w.calls, []); assertEquals(reactivation.w.writes, []);
  assert(!reactivation.w.calls.some((c) => c.method === "POST" && c.path === "/payments"));

  const quote = scheduleWorld(); quote.w.sub.status = "inadimplente";
  const q = await quote.run("quote", B);
  assertEquals(q.status, 200);
  assertEquals((q.body.before as { total: number }).total, 1994);
  assertEquals((q.body.after as { total: number }).total, 497);
  assertEquals(quote.w.calls, []); assertEquals(quote.w.writes, []);

  for (const status of ["pendente", "expirado"]) {
    const x = scheduleWorld(); x.w.sub.status = status;
    const result = await x.run("add_brand", B, "presenca");
    assertEquals([result.status, result.body.error], [409, "sem_assinatura_ativa"]);
    assertEquals(x.w.calls, []); assertEquals(x.w.writes, []);
  }
  const unbound = scheduleWorld();
  Object.assign(unbound.w.sub, { status: "inadimplente", asaas_subscription_id: null });
  const u = await unbound.run("add_brand", B, "presenca");
  assertEquals([u.status, u.body.error], [409, "sem_assinatura_ativa"]);
  assertEquals(unbound.w.calls, []); assertEquals(unbound.w.writes, []);

  const { MSG_MENSALIDADE_VENCIDA } = await import("./messages.ts");
  assertEquals(MSG_MENSALIDADE_VENCIDA, "Há uma mensalidade vencida. Assim que ela for paga, você poderá incluir a marca.");
  assertEquals(BLOCK_MESSAGES.mensalidade_vencida, MSG_MENSALIDADE_VENCIDA);
  assertEquals(BLOCK_MESSAGES.mensalidade_vencida_ajuste, "Há uma mensalidade vencida. Assim que ela for paga, você poderá fazer ajustes nas marcas.");
  assert(BLOCK_MESSAGES.mensalidade_vencida !== BLOCK_MESSAGES.mensalidade_vencida_ajuste);
});
