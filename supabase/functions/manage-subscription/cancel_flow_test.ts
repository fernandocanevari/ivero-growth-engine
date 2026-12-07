import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GoTrueClient } from "npm:@supabase/auth-js";

// Disable SDK background refresh only in this isolated test process.
GoTrueClient.prototype.startAutoRefresh = async () => {};

// Real entrypoint, intercepted HTTP only: no provider/database request can escape.
// Run this file in its own `deno test` invocation (it captures Deno.serve).
let handler: ((req: Request) => Promise<Response>) | null = null;
const originalServe = Deno.serve;
Object.defineProperty(Deno, "serve", { configurable: true, value: (h: (req: Request) => Promise<Response>) => { handler = h; } });
await import("./index.ts");
Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });

const day = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * day).toISOString();
const EMAIL = "cliente@teste.com.br";
const OTHER_USER = "0f5b2b8e-8c55-4c39-9a3a-2a0f2f6f9d11";
const UNVERIFIED = "Não conseguimos confirmar o cancelamento agora e, por isso, nada foi alterado. Tente de novo em instantes.";

type Sub = { id: string; customer: string; status: string; externalReference?: string; dateCreated?: string; deleted?: boolean; value?: number; cycle?: string };
interface Provider {
  /** Clientes do Asaas com o e-mail da conta (paginados de 1 em 1 no mock). */
  customers?: { id: string; email: string; cpfCnpj?: string }[];
  /** HTTP forçado no GET /subscriptions/{id}. */
  lookupStatus?: Record<string, number>;
  /** Simula queda de rede (timeout) em qualquer chamada ao Asaas. */
  networkDown?: boolean;
  subs?: Sub[];
  /** status HTTP forçado no DELETE de uma assinatura. */
  deleteStatus?: Record<string, number>;
  /** DELETE responde 200 mas a assinatura continua ACTIVE. */
  deleteIgnored?: Set<string>;
  /** HTTP forçado na busca de clientes. */
  customersStatus?: number;
  /** Cobranças da assinatura (GET /subscriptions/{id}/payments, filtra ?status=). */
  payments?: Record<string, unknown>[];
  /** INVOICE-HISTORY: cobranças por assinatura (sobrepõe `payments` para o id listado). */
  paymentsBySub?: Record<string, Record<string, unknown>[]>;
  /** INVOICE-HISTORY: cobranças do cliente (GET /payments?customer=). */
  customerPayments?: Record<string, unknown>[];
  /** INVOICE-HISTORY: HTTP forçado em GET /payments?customer=. */
  customerPaymentsStatus?: number;
}

async function call(action: string, row: Record<string, unknown>, provider: Provider = {}) {
  const originalFetch = globalThis.fetch;
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_API_KEY_SANDBOX", "ASAAS_ENV"];
  const previous = envNames.map((key) => Deno.env.get(key));
  const values = ["https://database.invalid", "test-anon", "test-service", "test-provider", "sandbox"];
  envNames.forEach((key, i) => Deno.env.set(key, values[i]));
  const calls: { url: string; method: string; body: any }[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = () => {};
  console.error = () => {};
  const subs = (provider.subs ?? []).map((s) => ({ ...s }));
  const customers = provider.customers ?? [];
  const assinatura = {
    id: "local-sub", plano: "presenca", status: "trial", asaas_subscription_id: "sub_test", asaas_subscription_id_anterior: null,
    asaas_customer_id: "cus_test", asaas_checkout_id: null, asaas_checkout_created_at: null,
    data_vencimento: inDays(28), trial_ends_at: inDays(5), ciclo_contratado: "mensal",
    ciclos_pagos: 0, counted_payment_ids: [], compromisso_inicio: null, compromisso_meses: 12,
    ...row,
  };
  const page = <T>(list: T[], url: URL) => {
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const data = list.slice(offset, offset + 1); // página de 1 item: força paginação
    return { object: "list", hasMore: offset + 1 < list.length, totalCount: list.length, data };
  };
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await req.json() : null;
    calls.push({ url: req.url, method: req.method, body });
    let data: unknown = null;
    let status = 200;
    if (url.hostname === "database.invalid") {
      if (url.pathname === "/auth/v1/user") data = { id: "test-user", aud: "authenticated", role: "authenticated" };
      // PATCH com return=representation (gravação condicional) devolve a linha casada.
      else if (req.method === "PATCH") data = (req.headers.get("Prefer") ?? "").includes("return=representation") ? [{ id: assinatura.id }] : null;
      // boundElsewhereIn: nenhuma outra linha segura a assinatura.
      else if (url.pathname === "/rest/v1/assinaturas" && url.search.includes("neq.")) data = [];
      else if (url.pathname === "/rest/v1/assinaturas") data = assinatura;
      else if (url.pathname === "/rest/v1/profiles") data = { email: EMAIL };
      else throw new Error(`Unexpected mocked database path: ${url.pathname}`);
    } else if (url.hostname === "sandbox.asaas.com") {
      if (provider.networkDown) throw new TypeError("network timeout");
      const p = url.pathname.replace("/api/v3", "");
      const subMatch = p.match(/^\/subscriptions\/([^/]+)$/);
      const custMatch = p.match(/^\/customers\/([^/]+)$/);
      if (custMatch && req.method === "GET") {
        const c = customers.find((x) => x.id === decodeURIComponent(custMatch[1]));
        if (!c) { status = 404; data = { errors: [] }; } else data = c;
      } else if (p === "/payments" && req.method === "GET" && url.searchParams.has("customer") && (provider.customerPayments || provider.customerPaymentsStatus)) {
        if (provider.customerPaymentsStatus) { status = provider.customerPaymentsStatus; data = { errors: [] }; }
        else data = { object: "list", hasMore: false, data: provider.customerPayments!.filter((x) => x.customer === url.searchParams.get("customer")) };
      } else if (p === "/payments" && req.method === "GET") {
        // Cobrança recorrente real não traz checkoutSession: lista vazia.
        data = page([], url);
      } else if (p === "/customers" && req.method === "GET") {
        if (provider.customersStatus) { status = provider.customersStatus; data = { errors: [{ description: "boom" }] }; }
        else if (url.searchParams.has("cpfCnpj")) {
          const list = customers.filter((c) => c.cpfCnpj === url.searchParams.get("cpfCnpj"));
          data = { object: "list", hasMore: false, totalCount: list.length, data: list };
        }
        else data = page(customers.filter((c) => c.email === url.searchParams.get("email")), url);
      } else if (p === "/subscriptions" && req.method === "GET") {
        data = page(subs.filter((s) => s.customer === url.searchParams.get("customer") && !s.deleted), url);
      } else if (subMatch && req.method === "DELETE") {
        const id = decodeURIComponent(subMatch[1]);
        const forced = provider.deleteStatus?.[id];
        const sub = subs.find((s) => s.id === id);
        if (forced) { status = forced; data = { errors: [{ description: "provider down" }] }; }
        else if (!sub) { status = 404; data = { errors: [{ description: "not found" }] }; }
        else { if (!provider.deleteIgnored?.has(id)) sub.deleted = true; data = { deleted: true, id }; }
      } else if (subMatch && req.method === "GET" && provider.lookupStatus?.[decodeURIComponent(subMatch[1])]) {
        status = provider.lookupStatus[decodeURIComponent(subMatch[1])]; data = { errors: [{ description: "provider down" }] };
      } else if (subMatch && req.method === "GET") {
        const sub = subs.find((s) => s.id === decodeURIComponent(subMatch[1]));
        if (!sub) { status = 404; data = { errors: [] }; } else data = sub;
      } else if (/^\/subscriptions\/[^/]+\/payments$/.test(p) && req.method === "GET") {
        const st = url.searchParams.get("status");
        const sid = decodeURIComponent(p.split("/")[2]);
        data = { object: "list", hasMore: false, data: (provider.paymentsBySub?.[sid] ?? provider.payments ?? []).filter((x) => !st || x.status === st) };
      } else if (p === "/payments" && req.method === "POST") data = { id: "pay_multa", invoiceUrl: "https://invoice.invalid/multa" };
      else throw new Error(`Unexpected mocked provider path: ${req.method} ${url.pathname}`);
    } else throw new Error("Network escape forbidden");
    return new Response(data === null ? null : JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  };
  try {
    const token = `${btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${btoa(JSON.stringify({ sub: "test-user", exp: 4102444800 }))}.c2ln`;
    assert(handler);
    const response = await handler(new Request("https://function.invalid", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action, motivo: "teste" }),
    }));
    const patchIndex = calls.findIndex((c) => c.method === "PATCH" && c.url.includes("/rest/v1/assinaturas"));
    const patch = patchIndex >= 0 ? calls[patchIndex].body : undefined;
    const deletes = calls.filter((c) => c.method === "DELETE").map((c) => decodeURIComponent(new URL(c.url).pathname.split("/").pop()!));
    const lastDeleteIndex = calls.map((c) => c.method).lastIndexOf("DELETE");
    const asaasCalls = calls.filter((c) => c.url.includes("sandbox.asaas.com"));
    const charges = asaasCalls.filter((c) => c.method === "POST" && c.url.includes("/payments")).length;
    return { status: response.status, data: await response.json(), patch, patchIndex, deletes, lastDeleteIndex, deleted: deletes.includes("sub_test"), charges, asaasCalls, calls, subs };
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
    console.error = originalError;
    envNames.forEach((key, i) => { const value = previous[i]; if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value); });
  }
}
const cancel = (row: Record<string, unknown>, provider: Provider = { subs: [{ id: "sub_test", customer: "cus_test", status: "ACTIVE" }] }) => call("cancel", row, provider);

// ── Comportamento anterior preservado (P15) ──────────────────────────────────
Deno.test("cancel em trial com fim no futuro: data_vencimento = trial_ends_at, isTrial, sem multa, remove no Asaas", async () => {
  const trialEnd = inDays(5);
  const r = await cancel({ trial_ends_at: trialEnd, data_vencimento: inDays(28) });
  assertEquals(r.status, 200);
  assertEquals(r.patch.status, "cancelado");
  assertEquals(r.patch.data_vencimento, trialEnd);
  assertEquals(r.data.accessUntil, trialEnd);
  assertEquals(r.data.acessoAte, trialEnd);
  assertEquals(r.data.isTrial, true);
  assertEquals(r.data.endsNow, false);
  assertEquals(r.data.multa, null);
  assertEquals(r.charges, 0);
  assert(r.deleted, "remoção da assinatura no Asaas deve continuar");
});

Deno.test("h) cancel de assinatura paga: data_vencimento intacta, isTrial false (como hoje)", async () => {
  const due = inDays(20);
  const r = await cancel({ status: "ativo", trial_ends_at: null, data_vencimento: due, ciclos_pagos: 2, counted_payment_ids: ["pay_1", "pay_2"] });
  assertEquals(r.status, 200);
  assertEquals(r.patch.status, "cancelado");
  assertEquals("data_vencimento" in r.patch, false);
  assertEquals(r.patch.asaas_subscription_id_anterior, "sub_test");
  assertEquals(r.data.acessoAte, due);
  assertEquals(r.data.accessUntil, due);
  assertEquals(r.data.isTrial, false);
  assert(r.deleted);
});

Deno.test("cancel em trial sem trial_ends_at: acesso termina agora", async () => {
  const before = Date.now();
  const r = await cancel({ trial_ends_at: null, data_vencimento: inDays(28) });
  assertEquals(r.data.isTrial, true);
  assertEquals(r.data.endsNow, true);
  const ms = new Date(r.patch.data_vencimento).getTime();
  assert(ms >= before && ms <= Date.now(), "data_vencimento deve ser agora");
  assertEquals(r.data.accessUntil, r.patch.data_vencimento);
});

Deno.test("cancel em trial já vencido: acesso termina agora", async () => {
  const before = Date.now();
  const r = await cancel({ trial_ends_at: inDays(-2), data_vencimento: inDays(28) });
  assertEquals(r.data.isTrial, true);
  assertEquals(r.data.endsNow, true);
  const ms = new Date(r.patch.data_vencimento).getTime();
  assert(ms >= before && ms <= Date.now());
});

Deno.test("trial em contrato anual (ciclosPagos 0): sem multa de fidelidade", async () => {
  const r = await cancel({ ciclo_contratado: "anual", ciclos_pagos: 0, compromisso_inicio: inDays(-2) });
  assertEquals(r.status, 200);
  assertEquals(r.data.ciclo, "anual");
  assertEquals(r.data.multa, null);
  assertEquals(r.charges, 0);
  assertEquals(r.data.isTrial, true);
});

// ── Fail-closed / descoberta robusta (P21) ───────────────────────────────────
const resumedRow = { asaas_subscription_id: null, asaas_customer_id: "cus_old", asaas_checkout_id: "ck_new", asaas_checkout_created_at: new Date().toISOString() };

Deno.test("a) id nulo + cliente velho: assinatura viva no cliente NOVO (mesmo e-mail) é removida, verificada e só então a linha cancela", async () => {
  const trialEnd = inDays(5);
  const r = await cancel({ ...resumedRow, trial_ends_at: trialEnd }, {
    customers: [{ id: "cus_old", email: EMAIL }, { id: "cus_new", email: EMAIL }],
    subs: [{ id: "sub_live", customer: "cus_new", status: "ACTIVE", externalReference: "test-user" }],
  });
  assertEquals(r.status, 200);
  assertEquals(r.deletes, ["sub_live"]);
  assert(r.lastDeleteIndex >= 0 && r.lastDeleteIndex < r.patchIndex, "DELETE precisa vir antes de gravar 'cancelado'");
  const relists = r.calls.filter((c, i) => i > r.lastDeleteIndex && c.url.includes("/subscriptions?customer=cus_new"));
  assert(relists.length >= 1, "relista o cliente novo depois do DELETE");
  assertEquals(r.patch.status, "cancelado");
  assertEquals(r.patch.asaas_subscription_id_anterior, "sub_live");
  assertEquals(r.patch.data_vencimento, trialEnd);
  assertEquals(r.subs.find((s) => s.id === "sub_live")?.deleted, true);
});

Deno.test("b) dois clientes com o mesmo e-mail, assinatura no segundo (paginação) → encontrada e removida", async () => {
  const r = await cancel({ ...resumedRow, asaas_customer_id: null }, {
    customers: [{ id: "cus_a", email: EMAIL }, { id: "cus_b", email: EMAIL }],
    subs: [{ id: "sub_b", customer: "cus_b", status: "ACTIVE" }],
  });
  assertEquals(r.status, 200);
  assertEquals(r.deletes, ["sub_b"]);
  assertEquals(r.patch.status, "cancelado");
});

Deno.test("c) DELETE 5xx → provider_unavailable, linha intacta, mensagem exata", async () => {
  const r = await cancel(resumedRow, {
    customers: [{ id: "cus_new", email: EMAIL }],
    subs: [{ id: "sub_live", customer: "cus_new", status: "ACTIVE" }],
    deleteStatus: { sub_live: 503 },
  });
  assertEquals(r.status, 200);
  assertEquals(r.data.ok, false);
  assertEquals(r.data.reason, "provider_unavailable");
  assertEquals(r.data.error, UNVERIFIED);
  assertEquals(r.patch, undefined, "linha não pode mudar");
});

Deno.test("c) verificação ainda vê assinatura ACTIVE → provider_unavailable, linha intacta, mensagem exata", async () => {
  const r = await cancel(resumedRow, {
    customers: [{ id: "cus_new", email: EMAIL }],
    subs: [{ id: "sub_live", customer: "cus_new", status: "ACTIVE" }],
    deleteIgnored: new Set(["sub_live"]),
  });
  assertEquals(r.status, 200);
  assertEquals(r.data.ok, false);
  assertEquals(r.data.reason, "provider_unavailable");
  assertEquals(r.data.error, UNVERIFIED);
  assertEquals(r.patch, undefined);
});

Deno.test("c) busca de clientes por e-mail falha → provider_unavailable, linha intacta", async () => {
  const r = await cancel(resumedRow, { customersStatus: 500 });
  assertEquals(r.status, 200);
  assertEquals(r.data.ok, false);
  assertEquals(r.data.reason, "provider_unavailable");
  assertEquals(r.data.error, UNVERIFIED);
  assertEquals(r.patch, undefined);
});

Deno.test("d) teste sem cartão (sem checkout/cliente/assinatura) → cancela como hoje, sem chamar o Asaas", async () => {
  const trialEnd = inDays(5);
  const r = await cancel({ asaas_subscription_id: null, asaas_customer_id: null, asaas_checkout_id: null, trial_ends_at: trialEnd }, {});
  assertEquals(r.status, 200);
  assertEquals(r.asaasCalls.length, 0);
  assertEquals(r.patch.status, "cancelado");
  assertEquals(r.patch.data_vencimento, trialEnd);
  assertEquals(r.patch.asaas_subscription_id_anterior, null);
});

Deno.test("f) assinatura com externalReference de OUTRO usuário nunca é removida", async () => {
  const r = await cancel(resumedRow, {
    customers: [{ id: "cus_new", email: EMAIL }],
    subs: [
      { id: "sub_other", customer: "cus_new", status: "ACTIVE", externalReference: OTHER_USER },
      { id: "sub_mine", customer: "cus_new", status: "ACTIVE" },
    ],
  });
  assertEquals(r.status, 200);
  assertEquals(r.deletes, ["sub_mine"]);
  assertEquals(r.subs.find((s) => s.id === "sub_other")?.deleted, undefined);
});

Deno.test("resolveSubId: cliente gravado sem assinatura não encerra a busca; acha pelo e-mail, vincula e troca o cliente velho (sem GET /checkouts)", async () => {
  const r = await call("list_invoices", resumedRow, {
    customers: [{ id: "cus_new", email: EMAIL }],
    subs: [{ id: "sub_live", customer: "cus_new", status: "ACTIVE", dateCreated: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) }],
  });
  assertEquals(r.status, 200);
  assertEquals(r.patch, { asaas_subscription_id: "sub_live", asaas_customer_id: "cus_new" });
  assertEquals(r.asaasCalls.some((c) => c.url.includes("/checkouts/")), false);
});

// ── P24: mensalidade vencida na tela de cobrança ──────────────────────────────
const LIVE_SUB = { subs: [{ id: "sub_test", customer: "cus_test", status: "ACTIVE" }] };
const OVERDUE_PAYMENTS = [
  { id: "pay_new", status: "OVERDUE", value: 497, dueDate: "2026-11-10", invoiceUrl: "https://invoice.invalid/new" },
  { id: "pay_old", status: "OVERDUE", value: 497, dueDate: "2026-10-10", invoiceUrl: "https://invoice.invalid/old" },
  { id: "pay_paid", status: "RECEIVED", value: 497, dueDate: "2026-09-10", invoiceUrl: "https://invoice.invalid/paid" },
];

Deno.test("P24 list_invoices devolve a vencida mais antiga em overdue", async () => {
  const r = await call("list_invoices", { status: "inadimplente", trial_ends_at: null }, { ...LIVE_SUB, payments: OVERDUE_PAYMENTS });
  assertEquals(r.status, 200);
  assertEquals(r.data.overdue, { id: "pay_old", value: 497, dueDate: "2026-10-10", invoiceUrl: "https://invoice.invalid/old" });
});

Deno.test("P24 list_invoices sem vencida → overdue null", async () => {
  const r = await call("list_invoices", { status: "ativo", trial_ends_at: null }, { ...LIVE_SUB, payments: [OVERDUE_PAYMENTS[2]] });
  assertEquals(r.data.overdue, null);
});

Deno.test("P24 update_card sem pendente usa a fatura vencida (sem updateCreditCard)", async () => {
  const r = await call("update_card", { status: "inadimplente", trial_ends_at: null }, { ...LIVE_SUB, payments: OVERDUE_PAYMENTS });
  assertEquals(r.data, { ok: true, success: true, url: "https://invoice.invalid/old" });
  assert(!r.asaasCalls.some((c) => c.url.includes("updateCreditCard")));
  assertEquals(r.charges, 0);
});

Deno.test("P24 update_card com pendente continua usando a pendente", async () => {
  const r = await call("update_card", { status: "ativo", trial_ends_at: null }, { ...LIVE_SUB, payments: [...OVERDUE_PAYMENTS, { id: "pay_p", status: "PENDING", invoiceUrl: "https://invoice.invalid/pending" }] });
  assertEquals(r.data.url, "https://invoice.invalid/pending");
});

Deno.test("P24 update_card sem pendente nem vencida → comportamento de hoje", async () => {
  const r = await call("update_card", { status: "ativo", trial_ends_at: null }, { ...LIVE_SUB, payments: [] });
  assertEquals(r.data.reason, "sem_cobranca_pendente");
});

// ── P30 e) cancelar de novo na janela do novo contrato (R3) ─────────────────
for (const trialEnd of [null, inDays(-40)]) {
  Deno.test(`P30 e) ativo, ciclos_pagos 0, trial_ends_at ${trialEnd ? "no passado" : "nulo"}, acesso futuro: data_vencimento intacta, sem multa, assinatura removida`, async () => {
    const due = inDays(9);
    const r = await cancel({
      status: "ativo", plano: "influencia", ciclo_contratado: "anual", trial_ends_at: trialEnd, data_vencimento: due,
      ciclos_pagos: 0, counted_payment_ids: ["p1", "p2", "p3"], compromisso_inicio: null, desconto_acumulado: null, ciclos_no_upgrade: null,
      asaas_subscription_id: "sub_test",
    });
    assertEquals(r.status, 200, JSON.stringify(r.data));
    assertEquals(r.patch.status, "cancelado");
    assertEquals("data_vencimento" in r.patch, false, "data_vencimento não é trocada por agora");
    assertEquals(r.data.accessUntil, due);
    assertEquals(r.data.acessoAte, due);
    assertEquals(r.data.isTrial, false);
    assertEquals(r.data.endsNow, false);
    assertEquals(r.data.multa, null);
    assertEquals(r.charges, 0, "nenhuma cobrança criada");
    assertEquals("multa_pendente_valor" in r.patch, false);
    assert(r.deleted, "assinatura do Asaas removida");
  });
}

// ── Fail-closed com vínculo / e-mail divergente (P29) ────────────────────────
// Fixtures realistas: assinatura recorrente de checkout SEM checkoutSession e
// SEM externalReference; o cliente do checkout tem o e-mail digitado na página.
const TYPED = "digitado-no-checkout@fixture.invalid";
const CPF = "00000000191";
const paidRow = {
  status: "ativo", plano: "influencia", ciclos_pagos: 1, counted_payment_ids: ["pay_1"],
  asaas_subscription_id: "sub_bound", asaas_customer_id: "cus_typed", asaas_checkout_id: "ck_1",
  asaas_checkout_created_at: new Date().toISOString(),
  checkout_context: { completed: true, requested: { value: 397 } },
};
const recurring = (id: string, customer: string): Sub => ({ id, customer, status: "ACTIVE", value: 397, cycle: "MONTHLY", dateCreated: new Date().toISOString().slice(0, 10) });
const noPII = (r: { calls: { url: string }[] }) => {
  for (const c of r.calls) assert(!c.url.includes("fixture.invalid") || !c.url.includes("sandbox"), "e-mail digitado nunca é consultado");
};

Deno.test("P29 a) id vinculado, e-mail do cliente ≠ conta, varredura vazia → remove pelo id e cancela", async () => {
  const r = await cancel(paidRow, { customers: [{ id: "cus_typed", email: TYPED }], subs: [recurring("sub_bound", "cus_typed")] });
  assertEquals(r.status, 200);
  assertEquals(r.deletes, ["sub_bound"]);
  assertEquals(r.patch.status, "cancelado");
  assertEquals(r.patch.asaas_subscription_id_anterior, "sub_bound");
  noPII(r);
});

Deno.test("P29 b) id vinculado + varredura acha a mesma → removida uma vez só", async () => {
  const r = await cancel({ ...paidRow, asaas_customer_id: "cus_acct" }, {
    customers: [{ id: "cus_acct", email: EMAIL }], subs: [recurring("sub_bound", "cus_acct")],
  });
  assertEquals(r.status, 200);
  assertEquals(r.deletes, ["sub_bound"]);
  assertEquals(r.patch.status, "cancelado");
});

Deno.test("P29 c) id vinculado + varredura acha segunda viva → ambas removidas", async () => {
  const r = await cancel(paidRow, {
    customers: [{ id: "cus_acct", email: EMAIL }],
    subs: [recurring("sub_bound", "cus_typed"), recurring("sub_extra", "cus_acct")],
  });
  assertEquals(r.status, 200);
  assertEquals(r.deletes.sort(), ["sub_bound", "sub_extra"]);
  assertEquals(r.patch.status, "cancelado");
});

Deno.test("P29 d) sem id, checkout concluído, descoberta por CPF vincula → removida e cancelada", async () => {
  const r = await cancel({ ...paidRow, asaas_subscription_id: null, asaas_customer_id: "cus_old" }, {
    customers: [{ id: "cus_old", email: EMAIL, cpfCnpj: CPF }, { id: "cus_typed", email: TYPED, cpfCnpj: CPF }],
    subs: [recurring("sub_real", "cus_typed")],
  });
  assertEquals(r.status, 200);
  assertEquals(r.deletes, ["sub_real"]);
  assertEquals(r.patch.status, "cancelado");
  assertEquals(r.patch.asaas_subscription_id_anterior, "sub_real");
  noPII(r);
});

Deno.test("P29 e) sem id, checkout concluído, nada encontrado → subscription_not_confirmed, linha intacta, sem multa", async () => {
  const r = await cancel({ ...paidRow, asaas_subscription_id: null, asaas_customer_id: "cus_old", ciclo_contratado: "anual", compromisso_inicio: inDays(-60) }, {
    customers: [{ id: "cus_old", email: EMAIL, cpfCnpj: CPF }], subs: [],
  });
  assertEquals(r.status, 200);
  assertEquals(r.data.ok, false);
  assertEquals(r.data.reason, "subscription_not_confirmed");
  assertEquals(r.data.message, "Não conseguimos confirmar a sua assinatura no sistema de pagamento, então ainda não cancelamos para você não continuar sendo cobrado. Tente de novo em alguns minutos.");
  assertEquals(r.data.error, r.data.message, "tela mostra o aviso de falha");
  assertEquals(r.patch, undefined, "linha não muda");
  assertEquals(r.charges, 0, "nenhuma multa criada");
  assertEquals(r.deletes, []);
});

Deno.test("P29 f) trial sem cartão e sem id → cancela como antes, sem Asaas", async () => {
  const trialEnd = inDays(5);
  const r = await cancel({ asaas_subscription_id: null, asaas_customer_id: null, asaas_checkout_id: null, trial_ends_at: trialEnd }, {});
  assertEquals(r.status, 200);
  assertEquals(r.asaasCalls.length, 0);
  assertEquals(r.patch.status, "cancelado");
  assertEquals(r.patch.data_vencimento, trialEnd);
});

Deno.test("P29 g) GET /subscriptions/{id} 404 → confirmada inexistente, cancela", async () => {
  const r = await cancel(paidRow, { customers: [], subs: [] });
  assertEquals(r.status, 200);
  assertEquals(r.deletes, []);
  assertEquals(r.patch.status, "cancelado");
  assert(r.calls.some((c) => c.method === "GET" && c.url.includes("/subscriptions/sub_bound")));
});

Deno.test("P29 h) Asaas 5xx na consulta → provider_unavailable, linha intacta", async () => {
  const r = await cancel(paidRow, { subs: [recurring("sub_bound", "cus_typed")], lookupStatus: { sub_bound: 503 } });
  assertEquals(r.status, 200);
  assertEquals(r.data.reason, "provider_unavailable");
  assertEquals(r.patch, undefined);
  assertEquals(r.deletes, []);
});

Deno.test("P29 h) Asaas 5xx no DELETE → provider_unavailable, linha intacta", async () => {
  const r = await cancel(paidRow, { subs: [recurring("sub_bound", "cus_typed")], deleteStatus: { sub_bound: 500 } });
  assertEquals(r.data.reason, "provider_unavailable");
  assertEquals(r.patch, undefined);
});

Deno.test("P29 h) timeout de rede → provider_unavailable, linha intacta", async () => {
  const r = await cancel(paidRow, { subs: [recurring("sub_bound", "cus_typed")], networkDown: true });
  assertEquals(r.status, 200);
  assertEquals(r.data.reason, "provider_unavailable");
  assertEquals(r.patch, undefined);
});

Deno.test("P29 i) anual com multa: multa criada só depois da remoção confirmada", async () => {
  const r = await cancel({ ...paidRow, ciclo_contratado: "anual", ciclos_pagos: 3, compromisso_inicio: inDays(-90) }, {
    customers: [], subs: [recurring("sub_bound", "cus_typed")],
  });
  assertEquals(r.status, 200);
  assertEquals(r.charges, 1);
  const chargeIdx = r.calls.findIndex((c) => c.method === "POST" && c.url.includes("/payments"));
  assert(r.lastDeleteIndex >= 0 && r.lastDeleteIndex < chargeIdx, "DELETE antes da cobrança da multa");
  assert(Number(r.patch.multa_pendente_valor) > 0);
});

Deno.test("P29 j) linha já cancelada → mesmo comportamento (reused, sem fail-closed)", async () => {
  const r = await cancel({ ...paidRow, status: "cancelado", asaas_subscription_id: null }, { customers: [], subs: [] });
  assertEquals(r.status, 200);
  assertEquals(r.data.reused, true);
  assertEquals(r.charges, 0);
});

// ── INVOICE-HISTORY (findings 78 + 79) ───────────────────────────────────────
const HID = "11111111-2222-4333-8444-555555555555";
const OTHER_HID = "99999999-2222-4333-8444-555555555555";
const pay = (id: string, status: string, extra: Record<string, unknown> = {}) =>
  ({ id, status, value: 497, dueDate: "2026-11-10", billingType: "CREDIT_CARD", customer: "cus_test", ...extra });
const ids = (r: { data: any }) => (r.data.invoices as any[]).map((i) => i.id);

Deno.test("INVOICE-HISTORY 1) mensal cancelada lista a cobrança confirmada da assinatura anterior", async () => {
  const r = await call("list_invoices", { id: HID, status: "cancelado", asaas_subscription_id: null, asaas_subscription_id_anterior: "sub_old", trial_ends_at: null }, {
    paymentsBySub: { sub_old: [pay("pay_497", "CONFIRMED")] }, customerPayments: [],
  });
  assertEquals(r.status, 200);
  assertEquals(ids(r), ["pay_497"]);
  assertEquals(r.data.invoices[0].kind, "monthly");
  assertEquals(r.data.invoices[0].billingType, "CREDIT_CARD");
  assertEquals(r.data.next, null);
  assertEquals(r.data.overdue, null);
});

Deno.test("INVOICE-HISTORY 2) anual ativa: diferença paga e multa pendente entram com o tipo certo; next/overdue só da assinatura", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", ciclo_contratado: "anual", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [pay("pay_next", "PENDING", { dueDate: "2026-12-10", value: 1197 })] },
    customerPayments: [
      pay("pay_dif", "RECEIVED", { externalReference: `prorata:${HID}:autoridade:1764000000000`, value: 480, paymentDate: "2026-11-20" }),
      pay("pay_mul", "PENDING", { externalReference: `fidelidade:${HID}:influencia`, value: 300, dueDate: "2026-11-01" }),
    ],
  });
  assertEquals(r.status, 200);
  assertEquals(ids(r), ["pay_next", "pay_dif", "pay_mul"]);
  const kind = Object.fromEntries((r.data.invoices as any[]).map((i) => [i.id, i.kind]));
  assertEquals(kind, { pay_next: "monthly", pay_dif: "difference", pay_mul: "penalty" });
  assertEquals(r.data.next.id, "pay_next");
  assertEquals(r.data.overdue, null);
});

Deno.test("INVOICE-HISTORY 3) ref de agência e de outra assinatura ficam de fora", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [] },
    customerPayments: [
      pay("pay_ag", "RECEIVED", { externalReference: `prorata:${HID}:agency:brand-1:1764000000000` }),
      pay("pay_o1", "RECEIVED", { externalReference: `prorata:${OTHER_HID}:presenca:1764000000000` }),
      pay("pay_o2", "PENDING", { externalReference: `fidelidade:${OTHER_HID}:presenca` }),
      pay("pay_free", "RECEIVED", { externalReference: null }),
    ],
  });
  assertEquals(r.status, 200);
  assertEquals(ids(r), []);
});

Deno.test("INVOICE-HISTORY 4) DELETED fica de fora (assinatura e avulsas)", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [pay("pay_ok", "CONFIRMED"), pay("pay_del", "DELETED")] },
    customerPayments: [pay("pay_mdel", "DELETED", { externalReference: `fidelidade:${HID}:presenca` })],
  });
  assertEquals(ids(r), ["pay_ok"]);
});

Deno.test("INVOICE-HISTORY 5) falha na busca extra ainda devolve as cobranças da assinatura", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [pay("pay_ok", "CONFIRMED"), pay("pay_next", "PENDING", { dueDate: "2026-12-10" })] },
    customerPaymentsStatus: 500,
  });
  assertEquals(r.status, 200);
  assertEquals(ids(r), ["pay_next", "pay_ok"]);
  assertEquals(r.data.next.id, "pay_next");
});

Deno.test("INVOICE-HISTORY 6) trial sem ids não faz nenhuma chamada ao Asaas", async () => {
  const r = await call("list_invoices", { id: HID, status: "trial", asaas_subscription_id: null, asaas_subscription_id_anterior: null, asaas_customer_id: null });
  assertEquals(r.status, 200);
  assertEquals(r.data.invoices, []);
  assertEquals(r.asaasCalls.length, 0);
});

// P70 — cobranças proporcionais da agência no histórico (nunca next/overdue).
const BRAND = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const agencyRef = (ts = 1764000000) => `prorata:${HID}:agency:${BRAND}:${ts}`;
const ADD_DESC = "Ivero — marca adicionada à agência (5 dia(s) restantes do ciclo)";
const RAISE_DESC = "Ivero — plano maior para marca da agência (5 dia(s) restantes do ciclo)";

Deno.test("P70 list_invoices: proporcional da agência entra com agencyLabel e kind difference", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [pay("pay_next", "PENDING", { dueDate: "2099-12-10", value: 994 })] },
    customerPayments: [
      pay("pay_add", "RECEIVED", { externalReference: agencyRef(), description: ADD_DESC, value: 82.83, paymentDate: "2026-11-20" }),
      pay("pay_up", "CONFIRMED", { externalReference: agencyRef(1764000001), description: RAISE_DESC, value: 66.67, paymentDate: "2026-11-21" }),
    ],
  });
  assertEquals(r.status, 200);
  const byId = Object.fromEntries((r.data.invoices as any[]).map((i) => [i.id, i]));
  assertEquals(byId.pay_add.kind, "difference");
  assertEquals(byId.pay_add.agencyLabel, "Marca adicionada");
  assertEquals(byId.pay_up.kind, "difference");
  assertEquals(byId.pay_up.agencyLabel, "Plano da marca alterado");
  assertEquals("agencyLabel" in byId.pay_next, false);
  assertEquals(r.data.next.id, "pay_next");
});

Deno.test("P70 list_invoices: proporcional PENDING da agência nunca vira next", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [pay("pay_next", "PENDING", { dueDate: "2099-12-10", value: 994 })] },
    customerPayments: [pay("pay_add", "PENDING", { externalReference: agencyRef(), description: ADD_DESC, value: 82.83, dueDate: "2026-01-02" })],
  });
  assertEquals(ids(r).includes("pay_add"), true);
  assertEquals(r.data.next.id, "pay_next");
  assertEquals(r.data.overdue, null);
});

Deno.test("P70 list_invoices: proporcional OVERDUE da agência nunca vira overdue", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [pay("pay_ok", "CONFIRMED", { dueDate: "2026-11-10" })] },
    customerPayments: [pay("pay_add", "OVERDUE", { externalReference: agencyRef(), description: ADD_DESC, value: 82.83, dueDate: "2026-11-01" })],
  });
  assertEquals(ids(r).includes("pay_add"), true);
  assertEquals(r.data.overdue, null);
  assertEquals(r.data.next?.id === "pay_add", false);
});

Deno.test("P70 list_invoices: mensal vencida continua sendo o overdue com proporcional vencido ao lado", async () => {
  const r = await call("list_invoices", { id: HID, status: "inadimplente", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [pay("pay_late", "OVERDUE", { dueDate: "2026-11-10", value: 994 })] },
    customerPayments: [pay("pay_add", "OVERDUE", { externalReference: agencyRef(), description: ADD_DESC, value: 82.83, dueDate: "2026-11-01" })],
  });
  assertEquals(r.data.overdue.id, "pay_late");
});

Deno.test("P70 list_invoices: ref de agência só casa no formato exato desta assinatura", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [] },
    customerPayments: [
      pay("pay_nots", "RECEIVED", { externalReference: `prorata:${HID}:agency:${BRAND}`, description: ADD_DESC }),
      pay("pay_other", "RECEIVED", { externalReference: `prorata:${OTHER_HID}:agency:${BRAND}:1764000000`, description: ADD_DESC }),
      pay("pay_tail", "RECEIVED", { externalReference: `${agencyRef()}:x`, description: ADD_DESC }),
    ],
  });
  assertEquals(ids(r), []);
});

Deno.test("P70 list_invoices: diferença individual segue sem agencyLabel", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [] },
    customerPayments: [pay("pay_dif", "RECEIVED", { externalReference: `prorata:${HID}:autoridade:1764000000000`, value: 480, paymentDate: "2026-11-20" })],
  });
  assertEquals(Object.keys(r.data.invoices[0]).sort(), ["billingType", "dueDate", "id", "invoiceUrl", "kind", "receiptUrl", "status", "value"]);
  assertEquals(r.data.invoices[0].kind, "difference");
});

const REACT_DESC = "Ivero — marca reativada na agência (5 dia(s) restantes do ciclo)";

Deno.test("P140 list_invoices: reativação da agência entra como 'Marca reativada'", async () => {
  const r = await call("list_invoices", { id: HID, status: "ativo", trial_ends_at: null }, {
    paymentsBySub: { sub_test: [pay("pay_next", "PENDING", { dueDate: "2099-12-10", value: 994 })] },
    customerPayments: [
      pay("pay_react", "PENDING", { externalReference: agencyRef(1764000002), description: REACT_DESC, value: 447.3, dueDate: "2026-12-09" }),
      pay("pay_add", "RECEIVED", { externalReference: agencyRef(), description: ADD_DESC, value: 82.83, paymentDate: "2026-11-20" }),
      pay("pay_up", "CONFIRMED", { externalReference: agencyRef(1764000001), description: RAISE_DESC, value: 66.67, paymentDate: "2026-11-21" }),
    ],
  });
  assertEquals(r.status, 200);
  const byId = Object.fromEntries((r.data.invoices as any[]).map((i) => [i.id, i]));
  assertEquals(byId.pay_react.kind, "difference");
  assertEquals(byId.pay_react.agencyLabel, "Marca reativada");
  assertEquals(byId.pay_add.agencyLabel, "Marca adicionada");
  assertEquals(byId.pay_up.agencyLabel, "Plano da marca alterado");
  assertEquals("agencyLabel" in byId.pay_next, false);
  assertEquals(r.data.next.id, "pay_next");
});
