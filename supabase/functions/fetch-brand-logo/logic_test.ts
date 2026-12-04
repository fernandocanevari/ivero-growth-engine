import { assert, assertEquals } from "jsr:@std/assert@1";
import { type Brand, canAccessBrand, type Deps, extractCandidates, GENERIC_LOGO_SVG, GENERIC_PATH, handle, isPrivateIp, logoPath, normalizeWebsite, sniffImage } from "./logic.ts";

const CORS = { "Access-Control-Allow-Origin": "*" };
const ADMIN = "00000000-0000-4000-8000-0000000000aa";
const AG1 = "00000000-0000-4000-8000-0000000000a1";
const AG2 = "00000000-0000-4000-8000-0000000000a2";
const OWNER = "00000000-0000-4000-8000-0000000000b1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function png(w = 64, h = 64, size = 800): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const dv = new DataView(b.buffer); dv.setUint32(16, w); dv.setUint32(20, h);
  return b;
}

type World = {
  brands: Brand[]; links: { agency_user_id: string; brand_id: string; status: string }[];
  uploads: string[]; removed: string[]; fetched: string[]; sites: Record<string, { status?: number; body?: Uint8Array | string; location?: string }>;
  raceOnUpdate?: (b: Brand, url: string) => void;
};
function makeDeps(w: World, dns: (h: string) => string[] | null = () => ["93.184.216.34"]): Deps {
  return {
    verifyJwt: (t) => Promise.resolve(t === "bad" ? null : t),
    isAdmin: (u) => Promise.resolve(u === ADMIN),
    getBrand: (i) => Promise.resolve(w.brands.find((b) => b.id === i) ? { ...w.brands.find((b) => b.id === i)! } : null),
    hasActiveAgencyLink: (u, b) => Promise.resolve(w.links.some((l) => l.agency_user_id === u && l.brand_id === b && l.status === "ativo")),
    listEligible: (after, limit) => Promise.resolve(w.brands.filter((b) => b.logo_url === "" && b.website !== "" && (!after || b.id > after))
      .sort((a, b) => a.id < b.id ? -1 : 1).slice(0, limit).map((b) => ({ ...b }))),
    countEligible: (after) => Promise.resolve(w.brands.filter((b) => b.logo_url === "" && b.website !== "" && (!after || b.id > after)).length),
    upload: (p) => { w.uploads.push(p); return Promise.resolve(true); },
    publicUrl: (p) => `https://x.supabase.co/storage/v1/object/public/brand-logos/${p}`,
    updateLogoIfEmpty: (bid, url) => {
      const b = w.brands.find((x) => x.id === bid)!;
      if (w.raceOnUpdate) { w.raceOnUpdate(b, url); }
      if (b.logo_url !== "") return Promise.resolve(0);
      b.logo_url = url; return Promise.resolve(1);
    },
    remove: (p) => { w.removed.push(p); return Promise.resolve(); },
    fetch: (url) => {
      w.fetched.push(url);
      const s = w.sites[url];
      if (!s) return Promise.resolve(new Response("nope", { status: 404 }));
      if (s.location) return Promise.resolve(new Response(null, { status: s.status ?? 302, headers: { location: s.location } }));
      return Promise.resolve(new Response(s.body as BodyInit, { status: s.status ?? 200 }));
    },
    resolveDns: (h) => Promise.resolve(dns(h)),
  };
}
const world = (over: Partial<World> = {}): World => ({ brands: [], links: [], uploads: [], removed: [], fetched: [], sites: {}, ...over });
const call = (deps: Deps, caller: string | null, body: unknown) =>
  handle(new Request("http://x/", { method: "POST", headers: caller ? { Authorization: `Bearer ${caller}` } : {}, body: JSON.stringify(body) }), deps, CORS);

Deno.test("(a) path auto/<id>.png for individual and NULL-user agency brand", async () => {
  const w = world({
    brands: [{ id: id(1), user_id: OWNER, website: "acme.com", logo_url: "" }, { id: id(2), user_id: null, website: "beta.com", logo_url: "" }],
    links: [{ agency_user_id: AG1, brand_id: id(2), status: "ativo" }],
    sites: { "https://acme.com/favicon.ico": { body: png() }, "https://beta.com/favicon.ico": { body: png() } },
  });
  const d = makeDeps(w);
  const r1 = await (await call(d, OWNER, { brand_id: id(1) })).json();
  const r2 = await (await call(d, AG1, { brand_id: id(2) })).json();
  assertEquals([r1.status, r2.status], ["saved", "saved"]);
  assertEquals(w.uploads, [`auto/${id(1)}.png`, `auto/${id(2)}.png`]);
  assert(w.uploads.every((p) => !p.includes("null/") && !p.includes("undefined/")));
  assertEquals(logoPath(id(2), "png"), `auto/${id(2)}.png`);
});

Deno.test("(i) agency brand with NULL user_id: only its active agency", async () => {
  const brand: Brand = { id: id(2), user_id: null, website: "beta.com", logo_url: "x" };
  const w = world({ brands: [brand], links: [{ agency_user_id: AG1, brand_id: id(2), status: "ativo" }, { agency_user_id: AG2, brand_id: id(2), status: "removido" }] });
  const d = makeDeps(w);
  assertEquals((await call(d, AG1, { brand_id: id(2) })).status, 200);
  const r = await call(d, AG2, { brand_id: id(2) });
  assertEquals([r.status, (await r.json()).reason], [403, "forbidden"]); // same brand, link 'removido'
  assertEquals((await call(d, OWNER, { brand_id: id(2) })).status, 403); // different agency/user
  assertEquals(await canAccessBrand(undefined, brand, d), false);
  assertEquals(await canAccessBrand(null, brand, d), false);
  assertEquals(await canAccessBrand(undefined, { ...brand, user_id: undefined as unknown as null }, d), false);
});

Deno.test("(i) removed status for the SAME agency → 403; individual owner ok, other → 403", async () => {
  const w = world({ brands: [{ id: id(3), user_id: null, website: "c.com", logo_url: "x" }, { id: id(4), user_id: OWNER, website: "d.com", logo_url: "x" }],
    links: [{ agency_user_id: AG1, brand_id: id(3), status: "removido" }] });
  const d = makeDeps(w);
  assertEquals((await call(d, AG1, { brand_id: id(3) })).status, 403);
  assertEquals((await call(d, OWNER, { brand_id: id(4) })).status, 200);
  assertEquals((await call(d, AG1, { brand_id: id(4) })).status, 403);
  assertEquals((await call(d, null, { brand_id: id(4) })).status, 401);
  assertEquals((await call(d, "bad", { brand_id: id(4) })).status, 401);
});

Deno.test("never overwrites an existing logo; removal skipped when row holds this same URL", async () => {
  const w = world({ brands: [{ id: id(5), user_id: OWNER, website: "e.com", logo_url: "" }], sites: { "https://e.com/favicon.ico": { body: png() } } });
  w.raceOnUpdate = (b, url) => { b.logo_url = url; }; // concurrent run saved the same file
  const r = await (await call(makeDeps(w), OWNER, { brand_id: id(5) })).json();
  assertEquals(r.status, "skipped_has_logo");
  assertEquals(w.removed, []);
  const w2 = world({ brands: [{ id: id(6), user_id: OWNER, website: "f.com", logo_url: "" }], sites: { "https://f.com/favicon.ico": { body: png() } } });
  w2.raceOnUpdate = (b) => { b.logo_url = "https://user/uploaded.png"; };
  const r2 = await (await call(makeDeps(w2), OWNER, { brand_id: id(6) })).json();
  assertEquals(r2.status, "skipped_has_logo");
  assertEquals(w2.removed, [`auto/${id(6)}.png`]);
  const w3 = world({ brands: [{ id: id(7), user_id: OWNER, website: "g.com", logo_url: "https://mine.png" }] });
  assertEquals((await (await call(makeDeps(w3), OWNER, { brand_id: id(7) })).json()).status, "skipped_has_logo");
  assertEquals(w3.fetched, []);
});

Deno.test("(j) backfill cursor pass with not_found brands", async () => {
  const brands: Brand[] = [1, 2, 3, 4, 5].map((n) => ({ id: id(n), user_id: n % 2 ? OWNER : null, website: `s${n}.com`, logo_url: "" }));
  const sites: World["sites"] = {};
  for (const n of [1, 3, 5]) sites[`https://s${n}.com/favicon.ico`] = { body: png() }; // 2 and 4 → not_found
  const w = world({ brands, sites });
  const d = makeDeps(w, () => ["93.184.216.34"]);
  // forbid google fallback for not_found brands
  const r1 = await (await call(d, ADMIN, { backfill: true, limit: 2 })).json();
  assertEquals(r1.results.map((x: { brand_id: string; status: string }) => [x.brand_id, x.status]), [[id(1), "saved"], [id(2), "not_found"]]);
  assertEquals([r1.next_cursor, r1.remaining], [id(2), 3]);
  const r2 = await (await call(d, ADMIN, { backfill: true, limit: 2, after: r1.next_cursor })).json();
  assertEquals(r2.results.map((x: { brand_id: string }) => x.brand_id), [id(3), id(4)]);
  assertEquals([r2.next_cursor, r2.remaining], [id(4), 1]);
  const r3 = await (await call(d, ADMIN, { backfill: true, limit: 2, after: r2.next_cursor })).json();
  assertEquals(r3.results.map((x: { brand_id: string }) => x.brand_id), [id(5)]);
  assertEquals([r3.next_cursor, r3.remaining], [null, 0]);
  const all = [...r1.results, ...r2.results, ...r3.results].map((x: { brand_id: string }) => x.brand_id);
  assertEquals(new Set(all).size, all.length); // nothing reprocessed in the pass
  assertEquals((await call(d, ADMIN, { backfill: true, after: "nope" })).status, 400);
  assertEquals((await call(d, OWNER, { backfill: true })).status, 403);
});

Deno.test("(j) dry_run with after counts only greater ids and writes nothing", async () => {
  const brands: Brand[] = [1, 2, 3, 4].map((n) => ({ id: id(n), user_id: OWNER, website: `s${n}.com`, logo_url: "" }));
  const w = world({ brands });
  const r = await (await call(makeDeps(w), ADMIN, { backfill: true, dry_run: true, after: id(2), limit: 1 })).json();
  assertEquals([r.total_eligible, r.brands.length, r.brands[0].brand_id, r.next_cursor, r.remaining], [2, 1, id(3), id(3), 1]);
  assertEquals([w.uploads, w.fetched, w.brands.every((b) => b.logo_url === "")], [[], [], true]);
});

Deno.test("limit capped at 25 and validated", async () => {
  const brands: Brand[] = Array.from({ length: 30 }, (_, i) => ({ id: id(i + 1), user_id: OWNER, website: `s.com`, logo_url: "" }));
  const d = makeDeps(world({ brands }), () => []);
  assertEquals((await (await call(d, ADMIN, { backfill: true, dry_run: true, limit: 99 })).json()).brands.length, 25);
  assertEquals((await call(d, ADMIN, { backfill: true, limit: 0 })).status, 400);
});

Deno.test("site normalization and SSRF host rules", () => {
  assertEquals(normalizeWebsite("  WWW.Acme.com/path?q=1 "), "https://www.acme.com");
  assertEquals(normalizeWebsite("http://acme.com:80/x"), "http://acme.com");
  for (const bad of ["", "localhost", "127.0.0.1", "http://10.0.0.1", "[::1]", "intranet", "a.local", "b.internal", "acme.com:8080", "ftp://acme.com", "2130706433"]) {
    assertEquals(normalizeWebsite(bad), null, bad);
  }
  for (const ip of ["10.1.2.3", "127.0.0.1", "169.254.169.254", "172.20.0.1", "192.168.1.1", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) assert(isPrivateIp(ip), ip);
  assert(!isPrivateIp("93.184.216.34"));
});

Deno.test("private DNS answer and redirect to private host are refused", async () => {
  const w = world({ brands: [{ id: id(8), user_id: OWNER, website: "evil.com", logo_url: "" }] });
  const r = await (await call(makeDeps(w, (h) => h === "evil.com" ? ["10.0.0.5"] : ["93.184.216.34"]), OWNER, { brand_id: id(8) })).json();
  assertEquals(r.status, "invalid_site");
  const w2 = world({ brands: [{ id: id(9), user_id: OWNER, website: "r.com", logo_url: "" }],
    sites: { "https://r.com/favicon.ico": { location: "http://169.254.169.254/latest" } } });
  const r2 = await (await call(makeDeps(w2, (h) => h === "www.google.com" ? [] : ["93.184.216.34"]), OWNER, { brand_id: id(9) })).json();
  assertEquals(r2.status, "not_found");
  assert(!w2.fetched.some((u) => u.includes("169.254")));
});

Deno.test("candidate order: JSON-LD, apple-touch (largest), png icon, favicon, google; mask-icon/og ignored", () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":"Organization","logo":{"url":"/ld.png"}}]}</script>
  <link rel="mask-icon" href="/mask.svg"><meta property="og:image" content="/og.png">
  <link rel="apple-touch-icon" sizes="57x57" href="/a57.png"><link rel="apple-touch-icon" sizes="180x180" href="/a180.png">
  <link rel="shortcut icon" href="/f.ico"><link rel="icon" type="image/png" href="/i.png">`;
  assertEquals(extractCandidates(html, "https://acme.com/", "https://acme.com"), [
    "https://acme.com/ld.png", "https://acme.com/a180.png", "https://acme.com/a57.png", "https://acme.com/i.png",
    "https://acme.com/f.ico", "https://acme.com/favicon.ico", "https://www.google.com/s2/favicons?domain=acme.com&sz=128",
  ]);
});

Deno.test("magic bytes: PNG ≥32px, small/SVG rejected", () => {
  assertEquals(sniffImage(png())?.ext, "png");
  assertEquals(sniffImage(png(16, 16)), null);
  assertEquals(sniffImage(png(64, 64, 400))?.ext, "png"); // P102b: PNG minimum is 200 bytes
  assertEquals(sniffImage(new TextEncoder().encode("<svg>" + " ".repeat(800) + "</svg>")), null);
  const jpg = new Uint8Array(600); jpg.set([0xff, 0xd8, 0xff]); assertEquals(sniffImage(jpg)?.ext, "jpg");
  const ico = new Uint8Array(600); ico.set([0, 0, 1, 0]); assertEquals(sniffImage(ico)?.ext, "ico");
});

// ---------- P102b ----------
const GEN_URL = `https://x.supabase.co/storage/v1/object/public/brand-logos/${GENERIC_PATH}`;
type Spy = { updates: [string, string][] };
function spyDeps(w: World, over: Partial<Deps> = {}): Deps & Spy {
  const d = makeDeps(w) as Deps & Spy;
  d.updates = [];
  const orig = d.updateLogoIfEmpty;
  d.updateLogoIfEmpty = (b, u) => { d.updates.push([b, u]); return orig(b, u); };
  return Object.assign(d, over);
}
const GOOGLE = (h: string) => `https://www.google.com/s2/favicons?domain=${h}&sz=128`;

Deno.test("P102b (a) not_found → generic once per batch, conditional write", async () => {
  const w = world({ brands: [{ id: id(1), user_id: OWNER, website: "a.com", logo_url: "" }, { id: id(2), user_id: null, website: "b.com", logo_url: "" }] });
  const d = spyDeps(w);
  const r = await (await call(d, ADMIN, { backfill: true })).json();
  assertEquals(r.results.map((x: { status: string; generic: boolean }) => [x.status, x.generic]), [["not_found", true], ["not_found", true]]);
  assertEquals(w.uploads, [GENERIC_PATH]);
  assertEquals(d.updates, [[id(1), GEN_URL], [id(2), GEN_URL]]);
  assert(w.brands.every((b) => b.logo_url === GEN_URL));
  assertEquals(w.removed, []);
});

Deno.test("P102b (b) unusable site → invalid_site + generic, zero fetch", async () => {
  const w = world({ brands: [{ id: id(3), user_id: OWNER, website: "http://127.0.0.1", logo_url: "" }] });
  const r = await (await call(spyDeps(w), OWNER, { brand_id: id(3) })).json();
  assertEquals([r.status, r.generic], ["invalid_site", true]);
  assertEquals(w.fetched, []);
});

Deno.test("P102b (c) empty website: onboarding done → generic; not done → nothing", async () => {
  const w = world({ brands: [{ id: id(4), user_id: OWNER, website: "  ", logo_url: "", onboarding_completed_at: "2026-01-01T00:00:00Z" }] });
  const r = await (await call(spyDeps(w), OWNER, { brand_id: id(4) })).json();
  assertEquals([r.status, r.generic, w.brands[0].logo_url], ["no_website", true, GEN_URL]);
  const w2 = world({ brands: [{ id: id(5), user_id: OWNER, website: "", logo_url: "", onboarding_completed_at: null }] });
  const d2 = spyDeps(w2);
  const r2 = await (await call(d2, OWNER, { brand_id: id(5) })).json();
  assertEquals([r2.status, r2.generic], ["no_website", false]);
  assertEquals([d2.updates, w2.uploads, w2.fetched, w2.brands[0].logo_url], [[], [], [], ""]);
});

Deno.test("P102b (d) non-empty logo (real or generic) → skipped, zero I/O", async () => {
  for (const logo of ["https://mine.png", GEN_URL]) {
    const w = world({ brands: [{ id: id(6), user_id: OWNER, website: "a.com", logo_url: logo }] });
    const d = spyDeps(w);
    const r = await (await call(d, OWNER, { brand_id: id(6) })).json();
    assertEquals(r.status, "skipped_has_logo");
    assertEquals([w.fetched, w.uploads, d.updates, w.brands[0].logo_url], [[], [], [], logo]);
  }
});

Deno.test("P102b (e) race on generic write → skipped, row untouched, generic file kept", async () => {
  const w = world({ brands: [{ id: id(7), user_id: OWNER, website: "a.com", logo_url: "" }] });
  w.raceOnUpdate = (b) => { b.logo_url = "https://user/manual.png"; };
  const r = await (await call(spyDeps(w), OWNER, { brand_id: id(7) })).json();
  assertEquals([r.status, r.generic, w.brands[0].logo_url, w.removed], ["skipped_has_logo", false, "https://user/manual.png", []]);
});

Deno.test("P102b (f) generic upload fails → storage_error, no update", async () => {
  const w = world({ brands: [{ id: id(8), user_id: OWNER, website: "a.com", logo_url: "" }] });
  const d = spyDeps(w, { upload: () => Promise.resolve(false) });
  const r = await (await call(d, OWNER, { brand_id: id(8) })).json();
  assertEquals([r.status, d.updates, w.brands[0].logo_url], ["storage_error", [], ""]);
});

Deno.test("P102b (g) google-favicon needs PNG ≥48; apple-touch 32x32 still ok", async () => {
  const w = world({ brands: [{ id: id(9), user_id: OWNER, website: "g.com", logo_url: "" }], sites: { [GOOGLE("g.com")]: { body: png(16, 16, 300) } } });
  const r = await (await call(spyDeps(w), OWNER, { brand_id: id(9) })).json();
  assertEquals([r.status, r.generic], ["not_found", true]);
  const w2 = world({ brands: [{ id: id(10), user_id: OWNER, website: "h.com", logo_url: "" }], sites: { [GOOGLE("h.com")]: { body: png(128, 128) } } });
  const r2 = await (await call(spyDeps(w2), OWNER, { brand_id: id(10) })).json();
  assertEquals([r2.status, r2.source, r2.generic], ["saved", "google-favicon", false]);
  const w3 = world({ brands: [{ id: id(11), user_id: OWNER, website: "k.com", logo_url: "" }], sites: {
    "https://k.com": { body: '<link rel="apple-touch-icon" href="/a.png">' }, "https://k.com/a.png": { body: png(32, 32) } } });
  const r3 = await (await call(spyDeps(w3), OWNER, { brand_id: id(11) })).json();
  assertEquals([r3.status, r3.source], ["saved", "https://k.com/a.png"]);
});

Deno.test("P102b (h) image limits: >1MB rejected, 300B PNG ok, 300B JPEG rejected", async () => {
  const w = world({ brands: [{ id: id(12), user_id: OWNER, website: "m.com", logo_url: "" }], sites: { "https://m.com/favicon.ico": { body: png(64, 64, 1_200_000) } } });
  const r = await (await call(spyDeps(w), OWNER, { brand_id: id(12) })).json();
  assertEquals([r.status, r.generic], ["not_found", true]);
  assertEquals(sniffImage(png(64, 64, 1_200_000)), null);
  assertEquals(sniffImage(png(40, 40, 300))?.ext, "png");
  const jpg = new Uint8Array(300); jpg.set([0xff, 0xd8, 0xff]); assertEquals(sniffImage(jpg), null);
});

Deno.test("P102b (i) GENERIC_LOGO_SVG is static and inert", () => {
  const s = GENERIC_LOGO_SVG.toLowerCase();
  assert(!s.includes("<script")); assert(!s.includes("<text")); assert(!/\son[a-z]+\s*=/.test(s));
  assert(s.includes('viewbox="0 0 128 128"'));
  // only the mandatory SVG namespace URI may contain "http" (no external references)
  assert(!s.replace('xmlns="http://www.w3.org/2000/svg"', "").includes("http"));
  assert(!s.includes("href"));
});
