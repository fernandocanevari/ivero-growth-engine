// P72 — reativação de agência cancelada. (base copiada de agency_cycle_flow_test)
// Agência é só mensal: mesmo que o cliente envie ciclo "anual", o servidor cota
// no mensal e grava ciclo_contratado "mensal". Entrada real da função; todo
// HTTP é interceptado — nenhuma chamada sai para banco ou Asaas.
import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GoTrueClient } from "npm:@supabase/auth-js";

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

const BRANDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];

let history: Record<string, unknown>[] = [];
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
      else if (url.pathname === "/rest/v1/agency_brands") data = req.method === "GET" ? BRANDS.map((brand_id) => ({ brand_id })) : null;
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

const agencyBody = () => ({
  plano: "presenca", nome: "Agência Teste", email: "agencia@example.test",
  agency: { brands: BRANDS.map((brand_id) => ({ brand_id, plano: "presenca" })) },
});
const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const brDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const cancelled = (until: number) => ({
  id: "row", status: "cancelado", data_vencimento: iso(until), trial_ends_at: iso(Date.now() - 40 * day),
  ciclos_pagos: 2, counted_payment_ids: ["p1", "p2"], ciclo_contratado: "mensal", asaas_checkout_id: null, created_at: iso(Date.now() - 60 * day),
});

Deno.test("P72 C1: cancelada com acesso em curso → recusa com a mensagem exata e nada é criado", async () => {
  const until = Date.UTC(2099, 0, 15, 15, 0, 0);
  history = [cancelled(until)];
  const r = await run(agencyBody());
  assertEquals(r.status, 200);
  assertEquals(r.data, {
    ok: false,
    reason: "reativacao_planos_diferentes",
    message: "Para reativar agora, mantenha os mesmos planos. Depois de reativada, você ajusta as marcas por aqui.",
  });
  assertEquals(r.calls.filter((c) => c.method !== "GET" && !c.url.includes("/auth/")).length, 0);
  assertEquals(r.calls.some((c) => c.url.includes("asaas.com")), false);
});

Deno.test("P72 C2: cancelada com acesso encerrado → checkout cobra hoje, sem teste grátis", async () => {
  history = [cancelled(Date.now() - 2 * day)];
  const r = await run(agencyBody());
  assertEquals(r.status, 200, JSON.stringify(r.data));
  const checkout = r.calls.find((c) => c.method === "POST" && c.url.endsWith("/api/v3/checkouts"))!;
  assertEquals(checkout.body.subscription.nextDueDate, brDay(new Date()));
  assertEquals(checkout.body.items[0].description, "3 marcas com 10% de desconto por volume");
  const writes = r.calls.filter((c) => c.url.includes("/rest/v1/assinaturas") && c.method !== "GET");
  assert(writes.length > 0);
  for (const w of writes) {
    const row = Array.isArray(w.body) ? w.body[0] : w.body;
    assert(row.status !== "trial", JSON.stringify(row));
  }
});

Deno.test("P72 C4: agência nunca ativada (sem histórico) segue como antes", async () => {
  history = [];
  const r = await run(agencyBody());
  assertEquals(r.status, 200);
  assert(r.data.checkoutUrl);
});

Deno.test("restaura o ambiente do processo de teste", () => {
  envNames.forEach((key, i) => { const v = previousEnv[i]; if (v === undefined) Deno.env.delete(key); else Deno.env.set(key, v); });
});
