import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { runAgencyAction, type AgencyStore, type LinkRow, type SubRow } from "./flow.ts";
import { MSG_CANCELAMENTO_NAO_FEITO, MSG_PEDIDO_NAO_REGISTRADO } from "./messages.ts";

const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NOW = new Date("2026-11-10T15:00:00Z");

type Options = {
  accountType?: string | null;
  subStatus?: string;
  asaasSubscriptionId?: string | null;
  pendingPaymentId?: string | null;
  targetPresent?: boolean;
  deleteStatus?: number;
  deleteThrows?: boolean;
  clearError?: string | null;
  callMissing?: boolean;
};

function cancelWorld(options: Options = {}) {
  const link: LinkRow = {
    id: "L1",
    brand_id: B,
    plano: "presenca",
    status: "removido",
    upgrade_pendente_payment_id: options.pendingPaymentId === undefined ? "pay_1" : options.pendingPaymentId,
    upgrade_pendente_em: NOW.toISOString(),
  };
  const sub: SubRow = {
    id: "local-sub",
    status: options.subStatus ?? "ativo",
    ciclo_contratado: "mensal",
    asaas_subscription_id: options.asaasSubscriptionId === undefined ? "sub_1" : options.asaasSubscriptionId,
    asaas_customer_id: "cus_1",
  };
  const w = {
    calls: [] as { path: string; method: string }[],
    clearPendingCalls: [] as { linkId: string; paymentId: string | null }[],
    updateLinkCalls: [] as unknown[][],
    updateSubscriptionCalls: [] as unknown[][],
  };
  const store: AgencyStore = {
    accountType: () => Promise.resolve(options.accountType === undefined ? "agency" : options.accountType),
    subscription: () => Promise.resolve(sub),
    links: () => Promise.resolve(options.targetPresent === false ? [] : [{ ...link }]),
    clearStale: () => Promise.resolve({ rows: 0 }),
    reserve: () => Promise.resolve({ rows: 1 }),
    release: () => Promise.resolve({ rows: 1 }),
    savePending: () => Promise.resolve({ rows: 1 }),
    clearPending: (linkId, paymentId) => {
      w.clearPendingCalls.push({ linkId, paymentId });
      return Promise.resolve(options.clearError ? { error: options.clearError } : { rows: 1 });
    },
    updateLink: (...args) => {
      w.updateLinkCalls.push(args);
      return Promise.resolve({ rows: 1 });
    },
    updateSubscription: (...args) => {
      w.updateSubscriptionCalls.push(args);
      return Promise.resolve({ rows: 1 });
    },
  };
  const call = (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    w.calls.push({ path, method });
    if (options.deleteThrows) return Promise.reject(new Error("network down"));
    const status = options.deleteStatus ?? 200;
    return Promise.resolve({ ok: status < 300, status, json: {}, text: "{}" });
  };
  const run = () => runAgencyAction(
    { userId: "agency", action: "cancel_pending", brandId: B },
    { store, call: options.callMissing ? null : call, now: () => NOW },
  );
  return { w, run };
}

Deno.test("P143 a: cancel_pending exclui a cobrança e limpa somente a pendência", async () => {
  const { w, run } = cancelWorld();
  const r = await run();
  assertEquals(r.status, 200);
  assertEquals(r.body, { ok: true, mode: "cancelled", brandId: B });
  assertEquals(w.calls, [{ path: "/payments/pay_1", method: "DELETE" }]);
  assertEquals(w.clearPendingCalls, [{ linkId: "L1", paymentId: "pay_1" }]);
  assertEquals(w.updateLinkCalls, []);
  assertEquals(w.updateSubscriptionCalls, []);
});

Deno.test("P143 b: DELETE 404 também confirma o cancelamento", async () => {
  const { w, run } = cancelWorld({ deleteStatus: 404 });
  const r = await run();
  assertEquals([r.status, r.body.mode], [200, "cancelled"]);
  assertEquals(w.clearPendingCalls, [{ linkId: "L1", paymentId: "pay_1" }]);
});

Deno.test("P143 c: DELETE 400 preserva a pendência e avisa que nada foi alterado", async () => {
  const { w, run } = cancelWorld({ deleteStatus: 400 });
  const r = await run();
  assertEquals([r.status, r.body.error], [502, MSG_CANCELAMENTO_NAO_FEITO]);
  assertEquals(w.clearPendingCalls, []);
  assertEquals(w.updateLinkCalls, []);
  assertEquals(w.updateSubscriptionCalls, []);
});

Deno.test("P143 d: erro lançado no DELETE preserva a pendência", async () => {
  const { w, run } = cancelWorld({ deleteThrows: true });
  const r = await run();
  assertEquals([r.status, r.body.error], [502, MSG_CANCELAMENTO_NAO_FEITO]);
  assertEquals(w.clearPendingCalls, []);
});

Deno.test("P143 e: marca sem cobrança pendente não chama o Asaas nem grava", async () => {
  const { w, run } = cancelWorld({ pendingPaymentId: null });
  const r = await run();
  assertEquals(r.status, 200);
  assertEquals(r.body, { ok: true, mode: "nothing_pending", brandId: B });
  assertEquals(w.calls, []);
  assertEquals(w.clearPendingCalls, []);
  assertEquals(w.updateLinkCalls, []);
  assertEquals(w.updateSubscriptionCalls, []);
});

Deno.test("P143 f: falha ao limpar depois do DELETE retorna erro de registro", async () => {
  const { w, run } = cancelWorld({ clearError: "db error" });
  const r = await run();
  assertEquals([r.status, r.body.error], [500, MSG_PEDIDO_NAO_REGISTRADO]);
  assertEquals(w.clearPendingCalls, [{ linkId: "L1", paymentId: "pay_1" }]);
});

Deno.test("P143 g: mensalidade vencida não bloqueia o cancelamento", async () => {
  const { w, run } = cancelWorld({ subStatus: "inadimplente" });
  const r = await run();
  assertEquals([r.status, r.body.mode], [200, "cancelled"]);
  assertEquals(w.calls, [{ path: "/payments/pay_1", method: "DELETE" }]);
  assertEquals(w.clearPendingCalls, [{ linkId: "L1", paymentId: "pay_1" }]);
});

Deno.test("P143 h: mantém 404 para marca de outra agência e 403 para conta individual", async () => {
  const foreign = cancelWorld({ targetPresent: false });
  const missing = await foreign.run();
  assertEquals([missing.status, missing.body.error], [404, "Marca não pertence à agência."]);
  assertEquals(foreign.w.calls, []);
  assertEquals(foreign.w.clearPendingCalls, []);

  const individual = cancelWorld({ accountType: "individual" });
  const forbidden = await individual.run();
  assertEquals([forbidden.status, forbidden.body.error], [403, "Conta não é de agência."]);
  assertEquals(individual.w.calls, []);
  assertEquals(individual.w.clearPendingCalls, []);
});

Deno.test("P143 i: trial com assinatura vinculada cancela sem entrar no trial edit", async () => {
  const { w, run } = cancelWorld({ subStatus: "trial", asaasSubscriptionId: "sub_trial" });
  const r = await run();
  assertEquals([r.status, r.body.mode], [200, "cancelled"]);
  assertEquals(w.calls, [{ path: "/payments/pay_1", method: "DELETE" }]);
  assertEquals(w.clearPendingCalls, [{ linkId: "L1", paymentId: "pay_1" }]);
  assertEquals(w.updateLinkCalls, []);
  assertEquals(w.updateSubscriptionCalls, []);
});
