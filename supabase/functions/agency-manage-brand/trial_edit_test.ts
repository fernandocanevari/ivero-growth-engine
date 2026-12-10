// P100 — agência em trial COM assinatura no Asaas: edição livre, sem cobrança. Store e Asaas em memória.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { runAgencyAction, type AgencyStore, type LinkRow, type SubRow } from "./flow.ts";
import { BLOCK_MESSAGES, MSG_ASSINATURA_NAO_ATUALIZADA } from "./messages.ts";
import { quoteAgency } from "../_shared/agency-pricing.ts";

const UID = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOW = new Date("2026-12-02T15:00:00Z");
const H = 3_600_000;
const iso = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

type Link = LinkRow & Record<string, unknown>;
function world(o: { links?: Link[]; sub?: Partial<SubRow> | null; account?: string } = {}) {
  const w = {
    links: (o.links ?? [
      { id: "L-A", brand_id: A, plano: null, plano_pretendido: "presenca", status: "ativo" },
      { id: "L-B", brand_id: B, plano: null, plano_pretendido: null, status: "ativo" },
    ]) as Link[],
    sub: o.sub === null ? null : { id: "S1", status: "trial", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", asaas_customer_id: "cus_1", trial_ends_at: iso(5 * 24 * H), ...(o.sub ?? {}) } as SubRow,
    linkPatches: [] as { id: string; patch: Record<string, unknown> }[],
    subPatches: [] as Record<string, unknown>[],
    calls: [] as { path: string; method: string; body: any }[],
    putStatus: [] as number[], failLink: false,
  };
  const ok = { rows: 1 };
  const store: AgencyStore = {
    accountType: () => Promise.resolve(o.account ?? "agency"),
    subscription: () => Promise.resolve(w.sub),
    links: () => Promise.resolve(w.links.map((l) => ({ ...l }))),
    clearStale: () => Promise.resolve(ok),
    reserve: () => Promise.resolve(ok),
    release: () => Promise.resolve(ok),
    savePending: () => Promise.resolve(ok),
    clearPending: () => Promise.resolve(ok),
    updateLink: (id, patch) => {
      w.linkPatches.push({ id, patch });
      if (w.failLink) return Promise.resolve({ error: "boom" });
      Object.assign(w.links.find((l) => l.id === id)!, patch);
      return Promise.resolve(ok);
    },
    updateSubscription: (_id, patch) => { w.subPatches.push(patch); return Promise.resolve(ok); },
  };
  const call = (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    w.calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    const status = method === "PUT" ? (w.putStatus.shift() ?? 200) : 200;
    return Promise.resolve({ ok: status < 300, status, json: {}, text: "" });
  };
  const run = (action: string, brandId: string, plano?: string) =>
    runAgencyAction({ userId: UID, action, brandId, plano }, { store, call, now: () => NOW });
  return { w, run };
}
const puts = (w: ReturnType<typeof world>["w"]) => w.calls.filter((c) => c.method === "PUT");
const FORBIDDEN = ["plano", "upgrade_pendente_plano", "upgrade_pendente_em", "upgrade_pendente_payment_id", "saida_agendada_em", "plano_agendado", "plano_agendado_em"];
const noForbidden = (w: ReturnType<typeof world>["w"]) => {
  for (const p of w.linkPatches) for (const k of FORBIDDEN) assert(!(k in p.patch), `wrote ${k}`);
  assertEquals(w.subPatches.length, 0, "assinaturas não pode ser atualizada");
};

Deno.test("(a) add_brand em trial: PUT com novo total, plano_pretendido gravado, sem cobrança", async () => {
  const { w, run } = world();
  const r = await run("add_brand", B, "influencia");
  const exp = quoteAgency([{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: "influencia" }], "mensal");
  assertEquals(exp.total, 1394);
  assertEquals(r.status, 200);
  assertEquals(r.body.mode, "trial_edit");
  assertEquals(puts(w).length, 1);
  assertEquals(puts(w)[0].path, "/subscriptions/sub_1");
  assertEquals(puts(w)[0].body, { value: exp.total, updatePendingPayments: true, description: "Ivero — Agência (2 marcas)" });
  assertEquals(w.linkPatches, [{ id: "L-B", patch: { plano_pretendido: "influencia" } }]);
  assertEquals(w.links[1].plano, null);
  noForbidden(w);
});

Deno.test("(b) terceira marca aplica 10%; remover volta a 0%", async () => {
  const { w, run } = world({ links: [
    { id: "L-A", brand_id: A, plano: null, plano_pretendido: "presenca", status: "ativo" },
    { id: "L-B", brand_id: B, plano: null, plano_pretendido: "influencia", status: "ativo" },
    { id: "L-C", brand_id: C, plano: null, plano_pretendido: null, status: "ativo" },
  ] });
  const r1 = await run("add_brand", C, "presenca");
  const three = quoteAgency([{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: "influencia" }, { brand_id: C, plano: "presenca" }], "mensal");
  assertEquals(three.discountPct, 10);
  assertEquals(puts(w)[0].body.value, three.total);
  assertEquals((r1.body.after as any).discountPct, 10);
  const r2 = await run("remove_brand", C);
  const two = quoteAgency([{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: "influencia" }], "mensal");
  assertEquals(r2.status, 200);
  assertEquals(puts(w)[1].body, { value: two.total, updatePendingPayments: true, description: "Ivero — Agência (2 marcas)" });
  assertEquals((r2.body.after as any).discountPct, 0);
  assertEquals(w.linkPatches[1], { id: "L-C", patch: { status: "removido", plano_pretendido: null } });
  assertEquals(r2.body.plano, null);
  noForbidden(w);
});

Deno.test("(c) change_brand_plan sobe e desce: PUT a cada troca, sem agendamento nem cobrança", async () => {
  const { w, run } = world();
  const up = await run("change_brand_plan", A, "autoridade");
  assertEquals(up.status, 200);
  assertEquals(puts(w)[0].body.value, quoteAgency([{ brand_id: A, plano: "autoridade" }], "mensal").total);
  const down = await run("change_brand_plan", A, "presenca");
  assertEquals(down.status, 200);
  assertEquals(puts(w)[1].body.value, quoteAgency([{ brand_id: A, plano: "presenca" }], "mensal").total);
  assertEquals(w.calls.filter((c) => c.method === "POST").length, 0);
  assertEquals(w.linkPatches.map((p) => p.patch), [{ plano_pretendido: "autoridade" }, { plano_pretendido: "presenca" }]);
  noForbidden(w);
});

Deno.test("(d) change_brand_plan para o mesmo plano → 400, nada chamado", async () => {
  const { w, run } = world();
  const r = await run("change_brand_plan", A, "presenca");
  assertEquals(r.status, 400);
  assertEquals(r.body.error, "A marca já está nesse plano.");
  assertEquals(w.calls.length, 0);
  assertEquals(w.linkPatches.length, 0);
});

Deno.test("(e) remover a última marca → 400; remover marca sem plano → removido sem Asaas", async () => {
  const { w, run } = world();
  const last = await run("remove_brand", A);
  assertEquals(last.status, 400);
  assertEquals(last.body.error, "A agência precisa manter ao menos 1 marca. Para encerrar, cancele a assinatura.");
  assertEquals(w.calls.length, 0);
  assertEquals(w.linkPatches.length, 0);
  const free = await run("remove_brand", B);
  assertEquals(free.status, 200);
  assertEquals(w.calls.length, 0);
  assertEquals(w.linkPatches, [{ id: "L-B", patch: { status: "removido" } }]);
});

Deno.test("(f) PUT falha → 502 sem gravar; banco falha → PUT de volta + 500 + alerta", async () => {
  const a = world();
  a.w.putStatus = [500];
  const r1 = await a.run("add_brand", B, "influencia");
  assertEquals(r1.status, 502);
  assertEquals(r1.body.error, MSG_ASSINATURA_NAO_ATUALIZADA);
  assertEquals(a.w.linkPatches.length, 0);

  const b = world();
  b.w.failLink = true;
  const errs: string[] = [];
  const orig = console.error;
  console.error = (...x: unknown[]) => { errs.push(x.map(String).join(" ")); };
  try {
    const r2 = await b.run("add_brand", B, "influencia");
    assertEquals(r2.status, 500);
    assertEquals(r2.body.error, "Não foi possível concluir agora. Já fomos avisados.");
  } finally { console.error = orig; }
  const p = puts(b.w);
  assertEquals(p.length, 2);
  assertEquals(p[1].body, { value: 497, updatePendingPayments: true, description: "Ivero — Agência (1 marca)" });
  assert(errs.some((e) => e.includes("ALERTA agência") && e.includes("L-B") && e.includes("S1")));
});

Deno.test("(g) janela de edição: <24h e nulo bloqueiam; 25h libera", async () => {
  for (const end of [iso(23 * H), null, "invalid"]) {
    const { w, run } = world({ sub: { trial_ends_at: end } });
    const r = await run("add_brand", B, "influencia");
    assertEquals(r.status, 200);
    assertEquals(r.body, { ok: false, reason: "trial_edicao_encerrada", message: "Seu teste termina em menos de 24 horas, então as mudanças ficam travadas até a primeira cobrança. Depois dela, é só voltar aqui e ajustar." });
    assertEquals(BLOCK_MESSAGES.trial_edicao_encerrada, r.body.message);
    assertEquals(w.calls.length, 0);
    assertEquals(w.linkPatches.length, 0);
  }
  const ok = world({ sub: { trial_ends_at: iso(25 * H) } });
  assertEquals((await ok.run("add_brand", B, "influencia")).body.mode, "trial_edit");
});

Deno.test("(h) quote em trial usa plano ?? plano_pretendido; quote ativo inalterado", async () => {
  const { w, run } = world();
  const r = await run("quote", B, "influencia");
  assertEquals(r.status, 200);
  assertEquals((r.body.before as any).total, 497);
  assertEquals((r.body.after as any).total, 1394);
  assertEquals(w.calls.length, 0);
  const at = world({ sub: { status: "ativo" }, links: [
    { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
    { id: "L-B", brand_id: B, plano: null, status: "ativo" },
  ] });
  const q = await at.run("quote", B, "influencia");
  const { charge: _charge, ...snapshots } = q.body as Record<string, unknown>;
  assertEquals(snapshots, {
    before: quoteAgency([{ brand_id: A, plano: "presenca" }], "mensal"),
    current: quoteAgency([{ brand_id: A, plano: "presenca" }], "mensal"),
    after: quoteAgency([{ brand_id: A, plano: "presenca" }, { brand_id: B, plano: "influencia" }], "mensal"),
  });
});

Deno.test("(i) trial sem id do Asaas → 409; keep_brand em trial → 400; ativo segue o fluxo antigo", async () => {
  const noId = world({ sub: { asaas_subscription_id: null } });
  const r = await noId.run("add_brand", B, "influencia");
  assertEquals(r.status, 409);
  assertEquals(r.body, { error: "sem_assinatura_ativa", message: "Ative a assinatura da agência para incluir marcas." });
  assertEquals(noId.w.calls.length, 0);
  const keep = world();
  const k = await keep.run("keep_brand", A);
  assertEquals(k.status, 400);
  assertEquals(k.body.error, "Não há nada agendado para esta marca.");
  for (const status of ["atrasado", "pendente"]) {
    const x = world({ sub: { status } });
    assertEquals((await x.run("add_brand", B, "influencia")).status, 409);
  }
  const none = world({ sub: null });
  assertEquals((await none.run("add_brand", B, "influencia")).status, 409);
  const at = world({ sub: { status: "ativo" }, links: [
    { id: "L-A", brand_id: A, plano: "presenca", status: "ativo" },
  ] });
  const same = await at.run("change_brand_plan", A, "presenca");
  assertEquals(same.status, 400);
  assertEquals(same.body.error, "A marca já está nesse plano.");
  assert(!("mode" in same.body));
});

Deno.test("(j) conta não-agência → 403", async () => {
  const { run } = world({ account: "individual" });
  assertEquals((await run("add_brand", B, "influencia")).status, 403);
});

Deno.test("(k) LINK_COLS do store real lê plano_pretendido", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const m = src.match(/export const LINK_COLS = "([^"]+)"/);
  assert(m, "LINK_COLS exportado");
  assert(m[1].split(",").map((s) => s.trim()).includes("plano_pretendido"));
});
