// P72 — cancelamento de agência: sem diferença a pagar e pedidos proporcionais
// pendentes encerrados. Entrada real da função; todo HTTP é interceptado.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GoTrueClient } from "npm:@supabase/auth-js";

GoTrueClient.prototype.startAutoRefresh = async () => {};

let handler: ((req: Request) => Promise<Response>) | null = null;
const originalServe = Deno.serve;
Object.defineProperty(Deno, "serve", { configurable: true, value: (h: (req: Request) => Promise<Response>) => { handler = h; } });
await import("./index.ts");
Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });

const day = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * day).toISOString();
const EMAIL = "agencia@teste.com.br";

interface Opts { row?: Record<string, unknown>; links?: Record<string, unknown>[]; paymentDeleteStatus?: number; action?: string }

async function call(o: Opts = {}) {
  const originalFetch = globalThis.fetch;
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_API_KEY_SANDBOX", "ASAAS_ENV"];
  const previous = envNames.map((k) => Deno.env.get(k));
  ["https://database.invalid", "test-anon", "test-service", "test-provider", "sandbox"].forEach((v, i) => Deno.env.set(envNames[i], v));
  const calls: { url: string; method: string; body: any }[] = [];
  const errors: string[] = [];
  const originalLog = console.log, originalError = console.error;
  console.log = () => {};
  console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
  const assinatura = {
    id: "local-sub", plano: "presenca", status: "ativo", asaas_subscription_id: "sub_test", asaas_subscription_id_anterior: null,
    asaas_customer_id: "cus_test", asaas_checkout_id: null, asaas_checkout_created_at: null, checkout_context: { completed: true },
    data_vencimento: inDays(20), trial_ends_at: null, ciclo_contratado: "anual", ciclos_pagos: 3, counted_payment_ids: ["p1", "p2", "p3"],
    compromisso_inicio: inDays(-90), compromisso_meses: 12, valor_consolidado: 994, desconto_volume_pct: 0,
    ...(o.row ?? {}),
  };
  const links = (o.links ?? []).map((l) => ({ ...l }));
  const subs = [{ id: "sub_test", customer: "cus_test", status: "ACTIVE", deleted: false }];
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await req.json() : null;
    calls.push({ url: req.url, method: req.method, body });
    let data: unknown = null;
    let status = 200;
    if (url.hostname === "database.invalid") {
      const path = url.pathname;
      if (path === "/auth/v1/user") data = { id: "agency-user", aud: "authenticated", role: "authenticated" };
      else if (path === "/rest/v1/profiles") data = { email: EMAIL, account_type: "agency" };
      else if (path === "/rest/v1/agency_brands" && req.method === "GET") {
        data = links.filter((l) => l.upgrade_pendente_payment_id || l.upgrade_pendente_em);
      } else if (path === "/rest/v1/agency_brands" && req.method === "PATCH") {
        const id = url.searchParams.get("id")!.replace("eq.", "");
        const l = links.find((x) => x.id === id);
        if (l) Object.assign(l, body);
        data = null;
      } else if (path === "/rest/v1/assinaturas" && req.method === "PATCH") data = [{ id: assinatura.id }];
      else if (path === "/rest/v1/assinaturas" && url.search.includes("neq.")) data = [];
      else if (path === "/rest/v1/assinaturas") data = assinatura;
      else throw new Error(`Unexpected mocked database path: ${req.method} ${path}`);
    } else if (url.hostname === "sandbox.asaas.com") {
      const p = url.pathname.replace("/api/v3", "");
      const subMatch = p.match(/^\/subscriptions\/([^/]+)$/);
      const payMatch = p.match(/^\/payments\/([^/]+)$/);
      if (p.startsWith("/customers/") && req.method === "GET") data = { id: "cus_test", email: EMAIL };
      else if (p === "/customers" && req.method === "GET") data = { object: "list", hasMore: false, data: [{ id: "cus_test", email: EMAIL }] };
      else if (p === "/subscriptions" && req.method === "GET") data = { object: "list", hasMore: false, data: subs.filter((s) => !s.deleted) };
      else if (subMatch && req.method === "DELETE") { subs[0].deleted = true; data = { deleted: true }; }
      else if (subMatch && req.method === "GET") { if (subs[0].deleted) { status = 404; data = { errors: [] }; } else data = subs[0]; }
      else if (payMatch && req.method === "DELETE") {
        if (o.paymentDeleteStatus) { status = o.paymentDeleteStatus; data = { errors: [] }; } else data = { deleted: true };
      } else if (p === "/payments" && req.method === "GET") data = { object: "list", hasMore: false, data: [] };
      else throw new Error(`Unexpected mocked provider path: ${req.method} ${url.pathname}`);
    } else throw new Error("Network escape forbidden");
    return new Response(data === null ? null : JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  };
  try {
    const b64url = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    const token = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: "agency-user", exp: 4102444800 })}.c2ln`;
    assert(handler);
    const res = await handler(new Request("https://function.invalid", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: o.action ?? "cancel", motivo: "teste" }),
    }));
    const subPatch = calls.find((c) => c.method === "PATCH" && c.url.includes("/rest/v1/assinaturas"))?.body;
    return { status: res.status, data: await res.json(), calls, links, errors, subPatch };
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog; console.error = originalError;
    envNames.forEach((k, i) => { const v = previous[i]; if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v); });
  }
}

const pendingLink = () => ({
  id: "L-B", brand_id: "b2", plano: "presenca", status: "ativo", upgrade_pendente_plano: "influencia", upgrade_pendente_diferenca: 133.33,
  upgrade_pendente_payment_id: "pay_b", upgrade_pendente_invoice_url: "https://i.invalid/b", upgrade_pendente_em: inDays(-1), upgrade_ultimo_payment_id: null,
});
const reservaLink = () => ({
  id: "L-C", brand_id: "b3", plano: null, status: "ativo", upgrade_pendente_plano: "presenca", upgrade_pendente_diferenca: null,
  upgrade_pendente_payment_id: null, upgrade_pendente_invoice_url: null, upgrade_pendente_em: inDays(0), upgrade_ultimo_payment_id: null,
});
const cleared = (l: Record<string, unknown>) =>
  [l.upgrade_pendente_plano, l.upgrade_pendente_diferenca, l.upgrade_pendente_payment_id, l.upgrade_pendente_invoice_url, l.upgrade_pendente_em];

Deno.test("P72 1) agência: cobrança pendente apagada, colunas limpas, sem diferença mesmo com 'anual' e ciclos pagos", async () => {
  const r = await call({ links: [pendingLink(), reservaLink()] });
  assertEquals(r.status, 200);
  assertEquals(r.data.ok, true);
  assertEquals(r.data.multa, null);
  assert(r.calls.some((c) => c.method === "DELETE" && c.url.endsWith("/payments/pay_b")));
  assertEquals(r.calls.some((c) => c.method === "POST" && c.url.includes("asaas.com")), false);
  const [b, c] = r.links;
  assertEquals(cleared(b), [null, null, null, null, null]);
  assertEquals(b.upgrade_ultimo_payment_id, "pay_b");
  assertEquals(cleared(c), [null, null, null, null, null]);
  assertEquals(c.upgrade_ultimo_payment_id, null);
  assertEquals([b.plano, b.status, c.plano, c.status], ["presenca", "ativo", null, "ativo"]);
  assertEquals(r.subPatch.status, "cancelado");
  for (const k of ["valor_consolidado", "desconto_volume_pct", "plano", "multa_pendente_valor", "multa_pendente_payment_id"]) {
    assertEquals(k in r.subPatch, false, k);
  }
  for (const c2 of r.calls.filter((x) => x.method === "PATCH" && x.url.includes("agency_brands"))) {
    assertEquals(["plano", "status", "removed_at"].some((k) => k in c2.body), false);
  }
});

Deno.test("P72 2) DELETE da cobrança falha: cancela mesmo assim, loga o ALERTA e limpa as colunas", async () => {
  const r = await call({ links: [pendingLink()], paymentDeleteStatus: 500 });
  assertEquals(r.data.ok, true);
  assertEquals(r.subPatch.status, "cancelado");
  assert(r.errors.some((e) => e.includes("ALERTA cancel agência: cobrança pendente não removida") && e.includes("pay_b") && e.includes("local-sub")));
  assertEquals(cleared(r.links[0]), [null, null, null, null, null]);
  assertEquals(r.links[0].upgrade_ultimo_payment_id, "pay_b");
});

Deno.test("P72 3) agência já cancelada: reenvio sem gravação na assinatura, sem diferença, limpeza vazia é no-op", async () => {
  const r = await call({
    row: { status: "cancelado", asaas_subscription_id: null, asaas_subscription_id_anterior: "sub_test", multa_pendente_valor: 300, multa_pendente_ciclos: 3 },
    links: [],
  });
  assertEquals(r.status, 200);
  assertEquals([r.data.ok, r.data.reused, r.data.multa], [true, true, null]);
  assertEquals(r.subPatch, undefined);
  assertEquals(r.calls.some((c) => c.method === "PATCH" && c.url.includes("agency_brands")), false);
  assertEquals(r.calls.some((c) => c.url.includes("/payments/")), false);
});

Deno.test("P72 A3) preview_cancel de agência 'anual' com ciclos pagos não mostra diferença", async () => {
  const r = await call({ action: "preview_cancel" });
  assertEquals(r.data, { ok: true, multa: { valor: 0, ciclos: 0 }, emCompromisso: false });
});
