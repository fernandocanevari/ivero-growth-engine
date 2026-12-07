import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { expireAgencyPendingOnOverdue, type AgencyOverdueStore } from "./agency-overdue-expire.ts";
import type { WebhookAsaas } from "./agency-upgrade-payment.ts";

function world(options: {
  agencyId?: string | null;
  charges?: { linkId: string; paymentId: string }[];
  statuses?: number[];
  throwDelete?: boolean;
  clearResult?: { error?: string | null; rows?: number };
  throwClear?: boolean;
} = {}) {
  const w = {
    reads: [] as string[],
    calls: [] as { path: string; method: string | undefined }[],
    clears: [] as { linkId: string; paymentId: string }[],
  };
  const store: AgencyOverdueStore = {
    agencyOf: (id) => { w.reads.push(`agencyOf:${id}`); return Promise.resolve(options.agencyId === undefined ? "agency_1" : options.agencyId); },
    pendingCharges: (id) => { w.reads.push(`pendingCharges:${id}`); return Promise.resolve(options.charges ?? [{ linkId: "link_1", paymentId: "pay_1" }]); },
    clearIfPending: (linkId, paymentId) => {
      w.clears.push({ linkId, paymentId });
      if (options.throwClear) throw new Error("clear unavailable");
      return Promise.resolve(options.clearResult ?? { rows: 1 });
    },
  };
  const asaas: WebhookAsaas = (path, init) => {
    w.calls.push({ path, method: init?.method });
    if (options.throwDelete && w.calls.length === 1) throw new Error("DELETE unavailable");
    const status = options.statuses?.[w.calls.length - 1] ?? 200;
    return Promise.resolve({ ok: status >= 200 && status < 300, status, json: null, text: "" });
  };
  const run = (client: WebhookAsaas | null = asaas) => expireAgencyPendingOnOverdue(store, client, "subscription_1");
  return { w, run };
}

async function captureLogs<T>(run: () => Promise<T>) {
  const errors: string[] = [];
  const logs: unknown[][] = [];
  const originalError = console.error;
  const originalLog = console.log;
  console.error = (...args: unknown[]) => { errors.push(args.map(String).join(" ")); };
  console.log = (...args: unknown[]) => { logs.push(args); };
  try { return { result: await run(), errors, logs }; }
  finally { console.error = originalError; console.log = originalLog; }
}

Deno.test("P138 1: successful DELETE clears the matched pending charge and counts one expiration", async () => {
  const { w, run } = world();
  const { result, errors, logs } = await captureLogs(() => run());
  assertEquals(result, { expired: 1, failed: 0 });
  assertEquals(w.reads, ["agencyOf:subscription_1", "pendingCharges:agency_1"]);
  assertEquals(w.calls, [{ path: "/payments/pay_1", method: "DELETE" }]);
  assertEquals(w.clears, [{ linkId: "link_1", paymentId: "pay_1" }]);
  assertEquals(errors, []);
  assertEquals(logs.length, 1);
  assertEquals(logs[0].slice(1), ["subscription_1", 1]);
});

Deno.test("P138 2: no pending charges or no agency is a pure no-op", async () => {
  for (const options of [{ charges: [] }, { agencyId: null }]) {
    const { w, run } = world(options);
    const { result, errors, logs } = await captureLogs(() => run());
    assertEquals(result, { expired: 0, failed: 0 });
    assertEquals(w.calls, []); assertEquals(w.clears, []);
    assertEquals(errors, []); assertEquals(logs, []);
    if (options.agencyId === null) assertEquals(w.reads, ["agencyOf:subscription_1"]);
  }
});

Deno.test("P138 3: DELETE 404 is already gone and clears the pending charge", async () => {
  const { w, run } = world({ statuses: [404] });
  const { result, errors } = await captureLogs(() => run());
  assertEquals(result, { expired: 1, failed: 0 });
  assertEquals(w.calls, [{ path: "/payments/pay_1", method: "DELETE" }]);
  assertEquals(w.clears, [{ linkId: "link_1", paymentId: "pay_1" }]);
  assertEquals(errors, []);
});

Deno.test("P138 4: DELETE 400 preserves a possibly paid charge and logs an ALERTA", async () => {
  const { w, run } = world({ statuses: [400] });
  const { result, errors, logs } = await captureLogs(() => run());
  assertEquals(result, { expired: 0, failed: 1 });
  assertEquals(w.clears, []); assertEquals(logs, []);
  assertEquals(errors.length, 1);
  assert(errors[0].startsWith("ALERTA agência:"));
  assert(errors[0].includes('"paymentId":"pay_1"'));
  assert(errors[0].includes('"status":400'));
});

Deno.test("P138 5: missing Asaas key preserves pending charges; empty pending list does not log", async () => {
  const pending = world();
  const { result, errors } = await captureLogs(() => pending.run(null));
  assertEquals(result, { expired: 0, failed: 1 });
  assertEquals(pending.w.calls, []); assertEquals(pending.w.clears, []);
  assertEquals(errors.length, 1);
  assert(errors[0].startsWith("ALERTA agência:"));
  assert(errors[0].includes("chave do Asaas ausente"));
  const empty = world({ charges: [] });
  const noOp = await captureLogs(() => empty.run(null));
  assertEquals(noOp.result, { expired: 0, failed: 0 });
  assertEquals(empty.w.calls, []); assertEquals(empty.w.clears, []);
  assertEquals(noOp.errors, []); assertEquals(noOp.logs, []);
});

Deno.test("P138 6: first DELETE 500 does not prevent the second charge from expiring", async () => {
  const { w, run } = world({ statuses: [500, 200], charges: [{ linkId: "link_1", paymentId: "pay_1" }, { linkId: "link_2", paymentId: "pay_2" }] });
  const { result, errors } = await captureLogs(() => run());
  assertEquals(result, { expired: 1, failed: 1 });
  assertEquals(w.calls, [{ path: "/payments/pay_1", method: "DELETE" }, { path: "/payments/pay_2", method: "DELETE" }]);
  assertEquals(w.clears, [{ linkId: "link_2", paymentId: "pay_2" }]);
  assertEquals(errors.length, 1); assert(errors[0].startsWith("ALERTA agência:"));
});

Deno.test("P138 7: clear error or zero affected rows counts failed without throwing", async () => {
  for (const clearResult of [{ error: "write failed" }, { rows: 0 }]) {
    const { w, run } = world({ clearResult });
    const { result, errors, logs } = await captureLogs(() => run());
    assertEquals(result, { expired: 0, failed: 1 });
    assertEquals(w.clears, [{ linkId: "link_1", paymentId: "pay_1" }]);
    assertEquals(errors.length, 1); assert(errors[0].startsWith("ALERTA agência:"));
    assertEquals(logs, []);
  }
});

Deno.test("P138: thrown DELETE continues to the next charge and encodes payment IDs", async () => {
  const { w, run } = world({ throwDelete: true, charges: [{ linkId: "link_1", paymentId: "pay/1" }, { linkId: "link_2", paymentId: "pay_2" }] });
  const { result, errors } = await captureLogs(() => run());
  assertEquals(result, { expired: 1, failed: 1 });
  assertEquals(w.calls, [{ path: "/payments/pay%2F1", method: "DELETE" }, { path: "/payments/pay_2", method: "DELETE" }]);
  assertEquals(w.clears, [{ linkId: "link_2", paymentId: "pay_2" }]);
  assertEquals(errors.length, 1); assert(errors[0].startsWith("ALERTA agência:"));
});

Deno.test("P138: thrown clear is caught and logged without escaping", async () => {
  const { w, run } = world({ throwClear: true });
  const { result, errors } = await captureLogs(() => run());
  assertEquals(result, { expired: 0, failed: 1 });
  assertEquals(w.clears, [{ linkId: "link_1", paymentId: "pay_1" }]);
  assertEquals(errors.length, 1); assert(errors[0].startsWith("ALERTA agência:"));
});