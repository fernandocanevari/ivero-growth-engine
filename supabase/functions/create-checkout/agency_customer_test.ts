// P96: a agência usa o mesmo cliente do Asaas que o individual (documento,
// endereço, celular → resolveAsaasCustomer → `customer` no checkout).
// Entrada real da função; todo HTTP é interceptado. Rode em invocação própria.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GoTrueClient } from "npm:@supabase/auth-js";

GoTrueClient.prototype.startAutoRefresh = async () => {};

const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_API_KEY_SANDBOX", "ASAAS_ENV"];
const envValues = ["https://database.invalid", "test-anon", "test-service", "test-provider", "sandbox"];
envNames.forEach((key, i) => Deno.env.set(key, envValues[i]));

let handler: ((req: Request) => Promise<Response>) | null = null;
const originalServe = Deno.serve;
Object.defineProperty(Deno, "serve", { configurable: true, value: (h: (req: Request) => Promise<Response>) => { handler = h; } });
await import("./index.ts");
Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });

const CPF = "52998224725";
const ADDRESS = { cep: "01310100", logradouro: "Avenida Paulista", numero: "10", bairro: "Bela Vista", cidade: "São Paulo", uf: "SP" };
const PHONE = "11987654321";
const FULL_PROFILE = { cpf_cnpj: CPF, celular: PHONE, cep: ADDRESS.cep, logradouro: ADDRESS.logradouro, numero_endereco: ADDRESS.numero, bairro: ADDRESS.bairro, cidade: ADDRESS.cidade, uf: ADDRESS.uf };
const ACCOUNT_EMAIL = "conta@example.test";
const BRANDS = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
type Call = { url: URL; method: string; body: any };

function trialRow() {
  return {
    id: "row-1", user_id: "user-1", status: "trial", plano: "presenca", ciclo_contratado: "mensal",
    trial_ends_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), ciclos_pagos: 0,
    asaas_subscription_id: null, asaas_customer_id: null, asaas_checkout_id: null, checkout_context: null,
    created_at: new Date().toISOString(),
  };
}

async function run(opts: { accountType: "agency" | "individual"; profile: Record<string, unknown>; body: Record<string, unknown> }) {
  const originalFetch = globalThis.fetch;
  const log = console.log, err = console.error, warn = console.warn;
  console.log = () => {}; console.error = () => {}; console.warn = () => {};
  const calls: Call[] = [];
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const text = req.method === "GET" ? "" : await req.text();
    calls.push({ url, method: req.method, body: text ? JSON.parse(text) : null });
    let data: unknown = null;
    if (url.hostname === "database.invalid") {
      if (url.pathname === "/auth/v1/user") data = { id: "user-1", aud: "authenticated", role: "authenticated", email: ACCOUNT_EMAIL };
      else if (url.pathname.startsWith("/rest/v1/rpc/")) data = true;
      else if (url.pathname === "/rest/v1/profiles") data = req.method === "GET" ? [{ account_type: opts.accountType, nome_completo: "Nome Perfil", ...opts.profile }] : null;
      else if (url.pathname === "/rest/v1/agency_brands") data = req.method === "GET" ? BRANDS.map((brand_id) => ({ brand_id })) : null;
      else if (url.pathname === "/rest/v1/assinaturas") {
        if (req.method !== "GET") data = url.searchParams.get("select") === "id" ? [{ id: "row-1" }] : null;
        else if (url.searchParams.get("asaas_subscription_id") === "not.is.null") data = [];
        else data = url.searchParams.get("select")?.includes("multa") ? [] : [trialRow()];
      } else throw new Error(`db path ${url.pathname}`);
    } else if (url.hostname === "sandbox.asaas.com") {
      const p = url.pathname;
      if (p === "/api/v3/checkouts" && req.method === "POST") data = { id: "chk_new", link: "https://checkout.invalid/chk_new" };
      else if (p === "/api/v3/customers" && req.method === "GET") data = { data: [] };
      else if (p === "/api/v3/customers" && req.method === "POST") data = { id: "cus_new" };
      else throw new Error(`provider path ${req.method} ${p}`);
    } else throw new Error("Network escape forbidden");
    return new Response(data === null ? null : JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    assert(handler);
    const b64url = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    const token = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: "user-1", email: ACCOUNT_EMAIL, exp: 4102444800 })}.c2ln`;
    const res = await handler!(new Request("https://function.invalid", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(opts.body),
    }));
    const asaas = calls.filter((c) => c.url.hostname === "sandbox.asaas.com");
    return {
      status: res.status, data: await res.json(), asaas,
      checkouts: asaas.filter((c) => c.method === "POST" && c.url.pathname === "/api/v3/checkouts"),
      customerCalls: asaas.filter((c) => c.url.pathname.startsWith("/api/v3/customers")),
      rowWrites: calls.filter((c) => c.url.pathname === "/rest/v1/assinaturas" && c.method !== "GET"),
      profileWrites: calls.filter((c) => c.url.pathname === "/rest/v1/profiles" && c.method !== "GET"),
    };
  } finally {
    globalThis.fetch = originalFetch;
    console.log = log; console.error = err; console.warn = warn;
  }
}

const agencyBody = (extra: Record<string, unknown> = {}) => ({
  plano: "presenca", nome: "Agência Teste", email: "digitado@outro.test", ciclo: "mensal",
  agency: { brands: BRANDS.map((brand_id) => ({ brand_id, plano: "presenca" })) }, ...extra,
});

Deno.test("P96 (a): agência com documento/endereço/celular no body → cliente criado, checkout só com customer, linha e perfil gravados", async () => {
  const r = await run({ accountType: "agency", profile: {}, body: agencyBody({ cpfCnpj: "529.982.247-25", endereco: ADDRESS, celular: PHONE }) });
  assertEquals(r.status, 200);
  assertEquals(r.data.success, true);
  const creates = r.customerCalls.filter((c) => c.method === "POST");
  assertEquals(creates.length, 1);
  assertEquals(creates[0].body.email, ACCOUNT_EMAIL);
  assertEquals(creates[0].body.cpfCnpj, CPF);
  assertEquals(creates[0].body.externalReference, "user-1");
  assertEquals(r.checkouts.length, 1);
  assertEquals(r.checkouts[0].body.customer, "cus_new");
  assert(!("customerData" in r.checkouts[0].body));
  assert(r.rowWrites.some((c) => c.body?.asaas_customer_id === "cus_new"));
  assertEquals(r.profileWrites.length, 1);
  assertEquals(r.profileWrites[0].body, { cpf_cnpj: CPF, celular: PHONE, cep: ADDRESS.cep, logradouro: ADDRESS.logradouro, numero_endereco: ADDRESS.numero, bairro: ADDRESS.bairro, cidade: ADDRESS.cidade, uf: ADDRESS.uf });
});

Deno.test("P96 (b): agência sem documento no body nem no perfil → documento_necessario, nenhuma chamada ao Asaas", async () => {
  const r = await run({ accountType: "agency", profile: {}, body: agencyBody() });
  assertEquals(r.status, 200);
  assertEquals(r.data.ok, false);
  assertEquals(r.data.reason, "documento_necessario");
  assertEquals(r.asaas.length, 0);
});

Deno.test("P96 (c): agência com documento inválido → documento_invalido, nenhuma chamada ao Asaas", async () => {
  const r = await run({ accountType: "agency", profile: {}, body: agencyBody({ cpfCnpj: "111.111.111-11", endereco: ADDRESS, celular: PHONE }) });
  assertEquals(r.data.ok, false);
  assertEquals(r.data.reason, "documento_invalido");
  assertEquals(r.asaas.length, 0);
});

Deno.test("P96 (d): agência com perfil completo e body sem dados → segue com os dados guardados", async () => {
  const r = await run({ accountType: "agency", profile: FULL_PROFILE, body: agencyBody() });
  assertEquals(r.data.success, true);
  assertEquals(r.profileWrites.length, 0);
  const creates = r.customerCalls.filter((c) => c.method === "POST");
  assertEquals(creates.length, 1);
  assertEquals(creates[0].body.cpfCnpj, CPF);
  assertEquals(creates[0].body.mobilePhone, PHONE);
  assertEquals(r.checkouts[0].body.customer, "cus_new");
  assert(!("customerData" in r.checkouts[0].body));
});

Deno.test("P96 (e): individual segue igual — customer no checkout, sem customerData", async () => {
  const r = await run({ accountType: "individual", profile: FULL_PROFILE, body: { plano: "presenca", nome: "Cliente", email: "x@y.test", ciclo: "mensal" } });
  assertEquals(r.data.success, true);
  assertEquals(r.checkouts.length, 1);
  assertEquals(r.checkouts[0].body.customer, "cus_new");
  assert(!("customerData" in r.checkouts[0].body));
  assert(r.rowWrites.some((c) => c.body?.asaas_customer_id === "cus_new"));
});

Deno.test("restaura o ambiente do processo de teste", () => {});
