import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleAgencyUpgradePayment, type AgencyWebhookStore } from "./agency-upgrade-payment.ts";

Deno.test("P78 D: paid addition excludes departing brand from next total but retains its access label", async () => {
  const pending = { id: "LB", agency_user_id: "agency", brand_id: "B", status: "ativo", plano: null, upgrade_pendente_plano: "presenca", upgrade_pendente_payment_id: "pay_B" };
  const patches: Record<string, unknown>[] = [];
  const calls: { method: string; body: Record<string, unknown> | null }[] = [];
  const store: AgencyWebhookStore = {
    findPending: () => Promise.resolve({ data: pending }),
    activeLinks: () => Promise.resolve([
      { brand_id: "A", plano: "autoridade", status: "ativo", saida_agendada_em: "2026-11-20" },
      { brand_id: "C", plano: "presenca", status: "ativo" },
    ]),
    subscription: () => Promise.resolve({ id: "S", status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1" }),
    updateLinkIfPending: (_id, _pid, patch) => { Object.assign(pending, patch); return Promise.resolve({ rows: 1 }); },
    updateSubscription: (_id, patch) => { patches.push(patch); return Promise.resolve({ rows: 1 }); },
  };
  const asaas = (_path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, body: init.body ? JSON.parse(String(init.body)) : null });
    return Promise.resolve({ ok: true, status: 200, json: { value: 1994 }, text: "" });
  };
  const result = await handleAgencyUpgradePayment(store, asaas, "PAYMENT_CONFIRMED", "pay_B");
  assertEquals(result?.status, 200);
  assertEquals(calls[1].body, { value: 994, updatePendingPayments: true, description: "Ivero — Agência (2 marcas)" });
  assertEquals(patches, [{ plano: "autoridade", valor_consolidado: 994, desconto_volume_pct: 0 }]);
  assertEquals([pending.plano, pending.status, pending.upgrade_pendente_payment_id], ["presenca", "ativo", null]);
});