// P103 — agência cancelada com acesso em curso reativa como a "retomada" individual.
// (mock copiado de agency_reactivation_test) Entrada real da função; todo HTTP é
// interceptado — nenhuma chamada sai para banco ou Asaas.
import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GoTrueClient } from "npm:@supabase/auth-js";
import { quoteAgency } from "../_shared/agency-pricing.ts";

GoTrueClient.prototype.startAutoRefresh = async () => {};

const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_API_KEY_SANDBOX", "ASAAS_ENV"];
const envValues = ["https://database.invalid", "test-anon", "test-service", "test-provider", "sandbox"];
const previousEnv = envNames.map((key) => Deno.env.get(key));
envNames.forEach((key, i) => Deno.env.set(key, envValues[i]));

let handler: ((req: Request) => Promise<Response>) | null = null;
const originalServe = Deno.serve;
Object.defineProperty(Deno, "serve", { configurable: true, value: (h: (req: Request) => Promise<Response>) => { handler = h; } });
await import("./index.ts");
Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });

const B1 = "11111111-1111-4111-8111-111111111111";
const B2 = "22222222-2222-4222-8222-222222222222";
const B3 = "33333333-3333-4333-8333-333333333333";
const B4 = "44444444-4444-4444-8444-444444444444"; // ativa SEM plano

let history: Record<string, unknown>[] = [];
let links: Record<string, unknown>[] = [];
async function run(body: Record<string, unknown>) {
  const originalFetch = globalThis.fetch;
  envNames.forEach((key, i) => Deno.env.set(key, envValues[i]));
  const calls: { url: string; method: string; body: any }[] = [];
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const text = req.method === "GET" ? "" : await req.text();
    const parsed = text ? JSON.parse(text) : null;
    calls.push({ url: req.url, method: req.method, body: parsed });
    let data: unknown = null;
    if (url.hostname === "database.invalid") {
      if (url.pathname === "/auth/v1/user") data = { id: "agency-usr", aud: "authenticated", role: "authenticated" };
      else if (url.pathname.startsWith("/rest/v1/rpc/")) data = true;
      else if (url.pathname === "/rest/v1/profiles") data = req.method === "GET" ? { account_type: "agency", cpf_cnpj: "52998224725", celular: "11987654321", cep: "01310100", logradouro: "Avenida Paulista", numero_endereco: "10", bairro: "Bela Vista", cidade: "São Paulo", uf: "SP" } : null;
      else if (url.pathname === "/rest/v1/agency_brands") data = req.method === "GET" ? links : null;
      else if (url.pathname === "/rest/v1/assinaturas") {
        const st = url.searchParams.get("status");
        const allowed = st?.startsWith("in.(") ? st.slice(4, -1).split(",") : null;
        let rows = allowed ? history.filter((h) => allowed.includes(String(h.status))) : history;
        if (url.searchParams.get("asaas_subscription_id") === "not.is.null") rows = rows.filter((h) => h.asaas_subscription_id);
        if (req.method !== "GET") data = req.method === "PATCH" ? [{ id: "row" }] : null;
        else if ((req.headers.get("Accept") ?? "").includes("vnd.pgrst.object")) data = rows[0] ?? null;
        else data = url.searchParams.has("limit") ? rows.slice(0, 1) : rows;
      }
      else throw new Error(`Unexpected mocked database path: ${url.pathname}`);
    } else if (url.hostname === "sandbox.asaas.com") {
      if (url.pathname === "/api/v3/checkouts" && req.method === "POST") data = { id: "chk_test", link: "https://checkout.invalid/chk_test" };
      else if (url.pathname === "/api/v3/customers" && req.method === "GET") data = { data: [] };
      else if (url.pathname === "/api/v3/customers" && req.method === "POST") data = { id: "cus_test" };
      else throw new Error(`Unexpected mocked provider path: ${url.pathname}`);
    } else throw new Error("Network escape forbidden");
    return new Response(data === null ? null : JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const b64url = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    const token = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: "agency-usr", email: "conta@example.test", exp: 4102444800 })}.c2ln`;
    assert(handler);
    const response = await handler!(new Request("https://function.invalid", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }));
    return { status: response.status, data: await response.json(), calls };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const brDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const brDisplay = (ymd: string) => ymd.split("-").reverse().join("/");
const bodyWith = (brands: { brand_id: string; plano: string }[]) => ({
  plano: "presenca", nome: "Agência Teste", email: "agencia@example.test", agency: { brands },
});
const paidLinks = () => [
  { brand_id: B1, plano: "presenca", plano_pretendido: null },
  { brand_id: B2, plano: "influencia", plano_pretendido: null },
  { brand_id: B3, plano: "autoridade", plano_pretendido: null },
  { brand_id: B4, plano: null, plano_pretendido: null },
];
const CONTRACTED = [
  { brand_id: B1, plano: "presenca" }, { brand_id: B2, plano: "influencia" }, { brand_id: B3, plano: "autoridade" },
];
const paidCancelled = (until: number) => ({
  id: "row", status: "cancelado", data_vencimento: iso(until), trial_ends_at: iso(Date.now() - 80 * day),
  ciclos_pagos: 3, counted_payment_ids: ["p1", "p2", "p3"], ciclo_contratado: "mensal", asaas_checkout_id: null,
  valor_consolidado: quoteAgency(CONTRACTED as any, "mensal").total, created_at: iso(Date.now() - 120 * day),
});
const nonGetDb = (calls: { url: string; method: string }[]) =>
  calls.filter((c) => c.url.includes("/rest/v1/") && !c.url.includes("/rpc/") && c.method !== "GET");

Deno.test("P103 a: retomada paga — nada cobrado hoje, 1ª cobrança no dia do data_vencimento, marcas intactas", async () => {
  const until = Date.now() + 40 * day;
  history = [paidCancelled(until)];
  links = paidLinks();
  const r = await run(bodyWith(CONTRACTED));
  assertEquals(r.status, 200, JSON.stringify(r.data));
  assert(r.data.checkoutUrl);
  assertEquals(r.data.retomaAcesso, true);
  assertEquals(r.data.primeiraCobranca, brDay(new Date(until)));
  assertEquals(r.data.acessoAte, iso(until));
  const checkouts = r.calls.filter((c) => c.method === "POST" && c.url.endsWith("/api/v3/checkouts"));
  assertEquals(checkouts.length, 1);
  const ck = checkouts[0].body;
  assertEquals(ck.subscription.nextDueDate, brDay(new Date(until)));
  assertEquals(ck.items.length, 1);
  const q = quoteAgency(CONTRACTED as any, "mensal");
  assertEquals(ck.items[0].value, q.total);
  assert(String(ck.items[0].description).startsWith(`Nada é cobrado hoje. A primeira cobrança é em ${brDisplay(brDay(new Date(until)))}`), ck.items[0].description);
  assert(String(ck.callback.successUrl).includes("/retorno-asaas-retomada"), ck.callback.successUrl);
  assertEquals(r.calls.filter((c) => c.url.includes("/rest/v1/agency_brands") && c.method !== "GET").length, 0);
  const writes = r.calls.filter((c) => c.url.includes("/rest/v1/assinaturas") && c.method !== "GET");
  // Única outra gravação: vínculo condicional do cliente Asaas (P96c, inalterado).
  assertEquals(writes.length, 2);
  assert(writes.some((x) => x.url.includes("asaas_customer_id=is.null") && Object.keys(x.body).join() === "asaas_customer_id"));
  const w = writes.find((x) => x.body?.checkout_context)!;
  assertEquals(w.method, "PATCH");
  assert(w.url.includes("status=eq.cancelado"), w.url);
  assertEquals(w.body.checkout_context.resumePaidUntil, iso(until));
  for (const k of ["status", "data_vencimento", "ciclos_pagos", "compromisso_inicio"]) assertEquals(k in w.body, false, k);
  console.log("P103 a: valor retomada", q.total, "valor_consolidado da linha cancelada", history[0].valor_consolidado);
});

for (const [label, brands] of [
  ["inclui a marca sem plano", [...CONTRACTED, { brand_id: B4, plano: "presenca" }]],
  ["omite uma marca contratada", CONTRACTED.slice(0, 2)],
  ["muda o plano de uma marca", [CONTRACTED[0], CONTRACTED[1], { brand_id: B3, plano: "presenca" }]],
  ["repete uma marca", [CONTRACTED[0], CONTRACTED[1], CONTRACTED[1]]],
] as const) {
  Deno.test(`P103 b: retomada que ${label} → reativacao_planos_diferentes, zero Asaas e zero gravações`, async () => {
    history = [paidCancelled(Date.now() + 40 * day)];
    links = paidLinks();
    const r = await run(bodyWith(brands as any));
    assertEquals(r.status, 200);
    assertEquals(r.data, {
      ok: false,
      reason: "reativacao_planos_diferentes",
      message: "Para reativar agora, mantenha os mesmos planos. Depois de reativada, você ajusta as marcas por aqui.",
    });
    assertEquals(r.calls.some((c) => c.url.includes("asaas.com")), false);
    assertEquals(nonGetDb(r.calls).length, 0);
  });
}

Deno.test("P103 c1: acesso termina hoje (Brasília) → recusa P72 exatamente como antes", async () => {
  // Fim do dia de hoje em Brasília menos 1 min: ainda no futuro, mesmo dia.
  const today = brDay(new Date());
  const until = Date.parse(`${today}T23:59:00-03:00`);
  assert(until > Date.now());
  history = [paidCancelled(until)];
  links = paidLinks();
  const r = await run(bodyWith(CONTRACTED));
  assertEquals(r.status, 200);
  assertEquals(r.data.reason, "reativacao_apos_acesso");
  assertEquals(r.data.message, `Sua assinatura foi cancelada e o acesso continua até ${brDisplay(today)}. Você poderá reativar depois dessa data.`);
  assertEquals(r.calls.some((c) => c.url.includes("asaas.com")), false);
  assertEquals(nonGetDb(r.calls).length, 0);
});

Deno.test("P103 c2: acesso já encerrado → contrato novo cobrado hoje, sem campos de retomada", async () => {
  history = [paidCancelled(Date.now() - 2 * day)];
  links = paidLinks();
  const all = [...CONTRACTED, { brand_id: B4, plano: "presenca" }];
  const r = await run(bodyWith(all));
  assertEquals(r.status, 200, JSON.stringify(r.data));
  assert(r.data.checkoutUrl);
  for (const k of ["retomaAcesso", "retomaTeste", "primeiraCobranca", "acessoAte"]) assertEquals(k in r.data, false, k);
  const ck = r.calls.find((c) => c.method === "POST" && c.url.endsWith("/api/v3/checkouts"))!.body;
  assertEquals(ck.subscription.nextDueDate, brDay(new Date()));
  assertEquals(ck.items[0].value, quoteAgency(all as any, "mensal").total);
  // Fluxo não-retomada: regra antiga (todas as ativas) e intenção gravada como antes.
  assertEquals(r.calls.filter((c) => c.url.includes("/rest/v1/agency_brands") && c.method === "PATCH").length, 4);
});

Deno.test("P103 d: agência cancelada no teste (sem pagamento) → retomaTeste, 1ª cobrança no fim do teste", async () => {
  const end = Date.now() + 5 * day;
  history = [{
    id: "row", status: "cancelado", data_vencimento: iso(end), trial_ends_at: iso(end), ciclos_pagos: 0,
    counted_payment_ids: [], ciclo_contratado: "mensal", asaas_checkout_id: null, created_at: iso(Date.now() - 2 * day),
  }];
  links = [
    { brand_id: B1, plano: null, plano_pretendido: "presenca" },
    { brand_id: B2, plano: null, plano_pretendido: "influencia" },
    { brand_id: B4, plano: null, plano_pretendido: null },
  ];
  const brands = [{ brand_id: B1, plano: "presenca" }, { brand_id: B2, plano: "influencia" }];
  const r = await run(bodyWith(brands));
  assertEquals(r.status, 200, JSON.stringify(r.data));
  assertEquals(r.data.retomaTeste, true);
  assertEquals(r.data.primeiraCobranca, brDay(new Date(end)));
  const ck = r.calls.find((c) => c.method === "POST" && c.url.endsWith("/api/v3/checkouts"))!.body;
  assertEquals(ck.subscription.nextDueDate, brDay(new Date(end)));
  assertEquals(ck.items[0].value, quoteAgency(brands as any, "mensal").total);
  assertEquals(r.calls.filter((c) => c.url.includes("/rest/v1/agency_brands") && c.method !== "GET").length, 0);
  const writes = r.calls.filter((c) => c.url.includes("/rest/v1/assinaturas") && c.method !== "GET");
  assertEquals(writes.length, 2);
  assert(writes.some((x) => x.url.includes("asaas_customer_id=is.null") && Object.keys(x.body).join() === "asaas_customer_id"));
  const w = writes.find((x) => x.body?.checkout_context)!;
  assert(w.url.includes("status=eq.cancelado"));
  assertEquals(w.body.checkout_context.resumeTrialEndsAt, iso(end));
  assertEquals("status" in w.body, false);
});

Deno.test("P103 e: multa pendente continua bloqueando antes de tudo", async () => {
  history = [{ ...paidCancelled(Date.now() + 40 * day), multa_pendente_valor: 120, multa_pendente_ciclos: 2, multa_pendente_payment_id: "pay_m", multa_pendente_invoice_url: "https://x.invalid" }];
  links = paidLinks();
  const r = await run(bodyWith(CONTRACTED));
  assertEquals(r.status, 200);
  assertEquals(r.data.reason, "multa_pendente");
  assertEquals(r.calls.some((c) => c.url.includes("asaas.com")), false);
  assertEquals(nonGetDb(r.calls).length, 0);
});

Deno.test("restaura o ambiente do processo de teste", () => {
  envNames.forEach((key, i) => { const v = previousEnv[i]; if (v === undefined) Deno.env.delete(key); else Deno.env.set(key, v); });
});
