// P69 — webhook da cobrança proporcional de agência. Banco e Asaas em memória.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleAgencyUpgradePayment, isAgencyUpgradeRef, type AgencyWebhookStore } from "./agency-upgrade-payment.ts";
import { parseUpgradeRef } from "./upgrade-payment.ts";
import { volumeDiscountPct } from "../_shared/agency-pricing.ts";

const UID = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function world(opts: { bPlano?: string | null; pedido?: string; asaasValue?: number; ciclo?: string; subStatus?: string; subId?: string | null } = {}) {
  const w = {
    links: [
      { id: "L-A", agency_user_id: UID, brand_id: A, plano: "presenca", status: "ativo" } as Record<string, unknown>,
      { id: "L-B", agency_user_id: UID, brand_id: B, plano: opts.bPlano ?? null, status: "ativo", upgrade_pendente_plano: opts.pedido ?? "presenca", upgrade_pendente_payment_id: "pay_b", upgrade_ultimo_payment_id: null } as Record<string, unknown>,
    ],
    subPatches: [] as Record<string, unknown>[],
    calls: [] as { path: string; method: string; body: any }[],
    putStatus: 200, putThrow: false,
  };
  const store: AgencyWebhookStore = {
    findPending: (pid) => Promise.resolve({ data: (w.links.find((l) => l.upgrade_pendente_payment_id === pid) ?? null) as never }),
    activeLinks: () => Promise.resolve(w.links.filter((l) => l.status === "ativo") as never),
    subscription: () => Promise.resolve({ id: "S", status: opts.subStatus ?? "ativo", ciclo_contratado: opts.ciclo ?? "mensal", asaas_subscription_id: opts.subId === undefined ? "sub_1" : opts.subId }),
    updateLinkIfPending: (id, pid, patch) => {
      const l = w.links.find((x) => x.id === id && x.upgrade_pendente_payment_id === pid);
      if (!l) return Promise.resolve({ rows: 0 });
      Object.assign(l, patch); return Promise.resolve({ rows: 1 });
    },
    updateSubscription: (_id, p) => { w.subPatches.push(p); return Promise.resolve({ rows: 1 }); },
  };
  const asaas = (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    w.calls.push({ path, method, body: init.body ? JSON.parse(String(init.body)) : null });
    if (method === "PUT" && w.putThrow) return Promise.reject(new Error("network"));
    const status = method === "PUT" ? w.putStatus : 200;
    const json = method === "GET" ? { value: opts.asaasValue ?? 497 } : {};
    return Promise.resolve({ ok: status < 300, status, json, text: "" });
  };
  const b = () => w.links.find((l) => l.id === "L-B")!;
  const send = (event: string, pid = "pay_b") => handleAgencyUpgradePayment(store, asaas, event, pid);
  return { w, b, send };
}

Deno.test("P69 6) pago: PUT com total do banco, depois marca promovida e assinatura-mãe atualizada", async () => {
  const { w, b, send } = world();
  const r = await send("PAYMENT_CONFIRMED");
  assertEquals(r?.status, 200);
  assertEquals(w.calls.find((c) => c.method === "PUT")!.body, { value: 994, updatePendingPayments: true, description: "Ivero — Agência (2 marcas)" });
  assertEquals([b().plano, b().status, b().upgrade_pendente_payment_id, b().upgrade_ultimo_payment_id], ["presenca", "ativo", null, "pay_b"]);
  assertEquals(w.subPatches, [{ plano: "presenca", valor_consolidado: 994, desconto_volume_pct: 0 }]);
});

Deno.test("P69 6) Asaas já com o valor novo: sem PUT, promove", async () => {
  const { w, b, send } = world({ asaasValue: 994 });
  await send("PAYMENT_RECEIVED");
  assertEquals(w.calls.some((c) => c.method === "PUT"), false);
  assertEquals(b().plano, "presenca");
});

Deno.test("P69 6) PUT transitório (5xx/rede/429) → 500 e nada gravado; permanente (4xx) → 200 e nada gravado", async () => {
  for (const [status, thr, expected] of [[503, false, 500], [429, false, 500], [200, true, 500], [400, false, 200]] as const) {
    const { w, b, send } = world();
    w.putStatus = status; w.putThrow = thr;
    const r = await send("PAYMENT_CONFIRMED");
    assertEquals(r?.status, expected);
    assertEquals([b().plano, b().upgrade_pendente_payment_id], [null, "pay_b"]);
    assertEquals(w.subPatches.length, 0);
  }
});

Deno.test("P69 6) reenvio do mesmo evento não muda nada", async () => {
  const { w, send } = world();
  await send("PAYMENT_CONFIRMED");
  const puts = w.calls.filter((c) => c.method === "PUT").length;
  const r = await send("PAYMENT_CONFIRMED");
  assertEquals(r, null); // sem pendência casada → index responde como avulsa (hoje)
  assertEquals(w.calls.filter((c) => c.method === "PUT").length, puts);
  assertEquals(w.subPatches.length, 1);
});

Deno.test("P69 6) marca já com o plano (ou maior) → pendência limpa, nunca promove duas vezes", async () => {
  const { w, b, send } = world({ bPlano: "autoridade", pedido: "influencia" });
  const r = await send("PAYMENT_CONFIRMED");
  assertEquals(r?.body.ignored, "agency_plan_already_held");
  assertEquals([b().plano, b().upgrade_pendente_payment_id], ["autoridade", null]);
  assertEquals(w.calls.some((c) => c.method === "PUT"), false);
  assertEquals(w.subPatches.length, 0);
});

Deno.test("P69 7) vencida/removida: cobrança removida (vencida), pendência limpa, marca e mensalidade intactas", async () => {
  for (const ev of ["PAYMENT_OVERDUE", "PAYMENT_DELETED"]) {
    const { w, b, send } = world();
    const r = await send(ev);
    assertEquals(r?.body.agency_upgrade, "expired");
    assertEquals(w.calls.some((c) => c.method === "DELETE" && c.path === "/payments/pay_b"), ev === "PAYMENT_OVERDUE");
    assertEquals(w.calls.some((c) => c.method === "PUT"), false);
    assertEquals([b().plano, b().upgrade_pendente_payment_id, b().upgrade_ultimo_payment_id], [null, null, "pay_b"]);
    assertEquals(w.subPatches.length, 0);
  }
});

Deno.test("P69 10) cobrança de agência sem pendência casada → null (index mantém 'one_off' de hoje)", async () => {
  const { w, send } = world();
  assertEquals(await send("PAYMENT_CONFIRMED", "pay_outro"), null);
  assertEquals(w.calls.length, 0);
  const ref = "prorata:dddddddd-dddd-4ddd-8ddd-dddddddddddd:agency:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb:1763000000";
  assert(isAgencyUpgradeRef(ref));
  assertEquals(parseUpgradeRef(ref), null);
  assertEquals(isAgencyUpgradeRef("prorata:dddddddd-dddd-4ddd-8ddd-dddddddddddd:presenca"), false);
});

Deno.test("P69 11) faixas: 2 marcas 0%, 3 marcas 10%, 10 marcas 10%, 25 marcas 10%", () => {
  assertEquals([2, 3, 10, 25].map(volumeDiscountPct), [0, 10, 10, 10]);
});

Deno.test("P69c) assinatura de agência marcada 'anual' no pagamento: PUT com total mensal", async () => {
  const { w, send } = world({ ciclo: "anual" });
  const r = await send("PAYMENT_CONFIRMED");
  assertEquals(r?.status, 200);
  assertEquals(w.calls.find((c) => c.method === "PUT")!.body.value, 994);
});

Deno.test("P72 B: pago depois do cancelamento → sem PUT, sem promoção, pendência limpa, 200 e ALERTA", async () => {
  for (const o of [{ subStatus: "cancelado", subId: null }, { subStatus: "cancelado", subId: "sub_1" }, { subStatus: "ativo", subId: null }]) {
    const { w, b, send } = world(o);
    const errors: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
    try {
      const r = await send("PAYMENT_CONFIRMED");
      assertEquals(r?.status, 200);
    } finally { console.error = orig; }
    assertEquals(w.calls.some((c) => c.method === "PUT"), false);
    assertEquals(w.subPatches.length, 0);
    assertEquals([b().plano, b().status, b().upgrade_pendente_payment_id, b().upgrade_pendente_plano, b().upgrade_ultimo_payment_id], [null, "ativo", null, null, "pay_b"]);
    assert(errors.some((e) => e.includes("ALERTA agência: pagamento recebido depois do cancelamento (devolver manualmente)") && e.includes("pay_b")));
  }
});
