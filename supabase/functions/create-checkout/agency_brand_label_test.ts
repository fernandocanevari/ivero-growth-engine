// P111 — texto do item do checkout da agência no singular para 1 marca (mock copiado de agency_resume_schedule_test).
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
const FUT = "2099-01-26";
const L = (brand_id: string, plano: string, extra: Record<string, unknown> = {}) =>
  ({ brand_id, plano, plano_pretendido: null, saida_agendada_em: null, plano_agendado: null, ...extra });
const cancelled = (until: number) => ({
  id: "row", status: "cancelado", data_vencimento: iso(until), trial_ends_at: iso(Date.now() - 80 * day),
  ciclos_pagos: 3, counted_payment_ids: ["p1", "p2", "p3"], ciclo_contratado: "mensal", asaas_checkout_id: null,
  valor_consolidado: 1794, created_at: iso(Date.now() - 120 * day),
});
const nonGetDb = (calls: { url: string; method: string }[]) =>
  calls.filter((c) => c.url.includes("/rest/v1/") && !c.url.includes("/rpc/") && c.method !== "GET");
const REFUSAL = {
  ok: false,
  reason: "reativacao_planos_diferentes",
  message: "Para reativar agora, mantenha os mesmos planos. Depois de reativada, você ajusta as marcas por aqui.",
};
const checkoutOf = (r: { calls: { url: string; method: string; body: any }[] }) => {
  const cks = r.calls.filter((c) => c.method === "POST" && c.url.endsWith("/api/v3/checkouts"));
  assertEquals(cks.length, 1);
  return cks[0].body;
};
const persisted = (r: { calls: { url: string; method: string; body: any }[] }) =>
  r.calls.find((c) => c.url.includes("/rest/v1/assinaturas") && c.method !== "GET" && c.body?.checkout_context)!.body.checkout_context;

Deno.test("P111 a: 1 marca → nome e descrição no singular", async () => {
  history = [cancelled(Date.now() + 40 * day)];
  links = [L(B1, "presenca")];
  const r = await run(bodyWith([{ brand_id: B1, plano: "presenca" }]));
  assertEquals(r.status, 200, JSON.stringify(r.data));
  const ck = checkoutOf(r);
  assertEquals(ck.items[0].name, "Ivero — Agência (1 marca)");
  console.log("P111 descrição:", ck.items[0].description);
  // Na retomada a descrição é "Nada é cobrado hoje. … " + base, então a base fica no FIM.
  assert(String(ck.items[0].description).endsWith(" 1 marca"), ck.items[0].description);
  assert(!String(ck.items[0].description).includes("1 marcas"), ck.items[0].description);
  assertEquals(ck.items[0].value, 497);
});

Deno.test("P111 b: 2 marcas → plural igual a hoje", async () => {
  history = [cancelled(Date.now() + 40 * day)];
  links = [L(B1, "influencia"), L(B2, "influencia")];
  const r = await run(bodyWith([{ brand_id: B1, plano: "influencia" }, { brand_id: B2, plano: "influencia" }]));
  assertEquals(r.status, 200, JSON.stringify(r.data));
  const ck = checkoutOf(r);
  assertEquals(ck.items[0].name, "Ivero — Agência (2 marcas)");
  assert(String(ck.items[0].description).endsWith(" 2 marcas"), ck.items[0].description);
});

Deno.test("P111 cleanup env", () => {
  envNames.forEach((key, i) => previousEnv[i] === undefined ? Deno.env.delete(key) : Deno.env.set(key, previousEnv[i]!));
});
