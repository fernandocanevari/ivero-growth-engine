// fetch-brand-logo: pure logic with injected I/O so every rule is testable.
import { z } from "npm:zod@3.23.8";

export const BUCKET = "brand-logos";
export const MAX_BYTES = 1_500_000; // home page read limit
export const MAX_IMAGE_BYTES = 1_000_000; // any candidate image
export const GENERIC_PATH = "auto/_generic.svg"; // shared by many brands: never removed
export const TIMEOUT_MS = 8000;
export const MAX_REDIRECTS = 3;
export const USER_AGENT = "IveroBot/1.0 (+https://ivero.com.br)";

export type Brand = { id: string; user_id: string | null; website: string; logo_url: string; onboarding_completed_at?: string | null };

// Our own static asset (never fetched): rounded square + storefront glyph.
export const GENERIC_LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">' +
  '<rect width="128" height="128" rx="28" fill="#EEEDFE"/>' +
  '<path d="M34 48l6-14h48l6 14z" fill="#7F77DD"/>' +
  '<rect x="34" y="48" width="60" height="8" fill="#7F77DD"/>' +
  '<rect x="38" y="56" width="52" height="38" fill="#3C3489"/>' +
  '<rect x="58" y="70" width="12" height="24" fill="#EEEDFE"/>' +
  '<rect x="44" y="64" width="10" height="10" fill="#EEEDFE"/>' +
  '<rect x="74" y="64" width="10" height="10" fill="#EEEDFE"/>' +
  '</svg>';

export interface Deps {
  verifyJwt(token: string): Promise<string | null>;
  isAdmin(userId: string): Promise<boolean>;
  getBrand(id: string): Promise<Brand | null>;
  hasActiveAgencyLink(agencyUserId: string, brandId: string): Promise<boolean>;
  listEligible(after: string | null, limit: number): Promise<Brand[]>; // logo_url='' AND website<>'' ORDER BY id ASC, id > after
  countEligible(after: string | null): Promise<number>;
  upload(path: string, bytes: Uint8Array, contentType: string): Promise<boolean>;
  publicUrl(path: string): string;
  updateLogoIfEmpty(brandId: string, url: string): Promise<number>; // rows changed
  remove(path: string): Promise<void>;
  fetch(url: string, init: RequestInit): Promise<Response>;
  resolveDns(host: string): Promise<string[] | null>; // null = DNS unavailable in runtime
}

// ---------- site / host validation ----------
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
export function isBlockedHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h || h.includes(":") || h.startsWith("[") || IPV4.test(h)) return true; // IP literals
  if (/^\d+$/.test(h) || /^0x/i.test(h)) return true; // numeric host forms
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (!h.includes(".")) return true;
  if (h.endsWith(".local") || h.endsWith(".internal")) return true;
  return false;
}

export function normalizeWebsite(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  if (isBlockedHostname(u.hostname)) return null;
  return `${u.protocol}//${u.hostname.toLowerCase()}`;
}

export function isPrivateIp(ip: string): boolean {
  const a = ip.toLowerCase();
  if (IPV4.test(a)) {
    const [p, q] = a.split(".").map(Number);
    return p === 0 || p === 10 || p === 127 || (p === 169 && q === 254) || (p === 172 && q >= 16 && q <= 31) ||
      (p === 192 && q === 168) || (p === 100 && q >= 64 && q <= 127) || p >= 224;
  }
  if (a === "::" || a === "::1") return true;
  if (a.startsWith("::ffff:")) return isPrivateIp(a.slice(7)) || !IPV4.test(a.slice(7));
  return /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || a.startsWith("ff");
}

export async function isUrlAllowed(url: string, deps: Pick<Deps, "resolveDns">): Promise<boolean> {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== "80" && u.port !== "443") return false;
  if (isBlockedHostname(u.hostname)) return false;
  const ips = await deps.resolveDns(u.hostname);
  if (ips === null) return true; // DNS not available: hostname rules only
  if (ips.length === 0) return false;
  return ips.every((ip) => !isPrivateIp(ip));
}

// ---------- bounded fetch with validated redirects ----------
export async function safeFetch(url: string, deps: Pick<Deps, "fetch" | "resolveDns">, maxBytes: number = MAX_BYTES): Promise<{ bytes: Uint8Array; finalUrl: string; contentType: string } | null> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!(await isUrlAllowed(current, deps))) return null;
    let res: Response;
    try {
      res = await deps.fetch(current, {
        redirect: "manual",
        headers: { "User-Agent": USER_AGENT, "Accept": "*/*" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch { return null; }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!loc) return null;
      try { current = new URL(loc, current).toString(); } catch { return null; }
      continue;
    }
    if (!res.ok || !res.body) { await res.body?.cancel().catch(() => {}); return null; }
    const len = Number(res.headers.get("content-length") ?? "0");
    if (len > maxBytes) { await res.body.cancel().catch(() => {}); return null; }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel().catch(() => {}); return null; }
        chunks.push(value);
      }
    } catch { return null; }
    const bytes = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { bytes.set(c, o); o += c.byteLength; }
    return { bytes, finalUrl: current, contentType: res.headers.get("content-type") ?? "" };
  }
  return null; // too many redirects
}

// ---------- candidate discovery ----------
export const GOOGLE_FAVICON_PREFIX = "https://www.google.com/s2/favicons?";
export const isGoogleFavicon = (url: string) => url.startsWith(GOOGLE_FAVICON_PREFIX);
function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1].toLowerCase()] = (m[3] ?? m[4] ?? m[5] ?? "").trim();
  }
  return out;
}
function maxSize(sizes: string | undefined): number {
  let best = 0;
  for (const s of (sizes ?? "").toLowerCase().split(/\s+/)) {
    const m = s.match(/^(\d+)x(\d+)$/);
    if (m) best = Math.max(best, Number(m[1]) * Number(m[2]));
  }
  return best;
}
function jsonLdLogos(node: unknown, out: string[]) {
  if (Array.isArray(node)) { node.forEach((n) => jsonLdLogos(n, out)); return; }
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  const types = ([] as unknown[]).concat(o["@type"] ?? []).map(String);
  if (types.some((t) => t === "Organization" || t === "Brand")) {
    const logo = o.logo;
    for (const l of ([] as unknown[]).concat(logo ?? [])) {
      if (typeof l === "string") out.push(l);
      else if (l && typeof l === "object") {
        const lo = l as Record<string, unknown>;
        const u = lo.url ?? lo.contentUrl;
        if (typeof u === "string") out.push(u);
      }
    }
  }
  if (o["@graph"]) jsonLdLogos(o["@graph"], out);
}

export function extractCandidates(html: string, baseUrl: string, siteOrigin: string): string[] {
  const out: string[] = [];
  const push = (href: string | undefined) => {
    if (!href) return;
    try {
      const u = new URL(href, baseUrl).toString();
      if (!out.includes(u)) out.push(u);
    } catch { /* ignore */ }
  };
  // 1. JSON-LD Organization/Brand logo
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const found: string[] = []; jsonLdLogos(JSON.parse(m[1].trim()), found); found.forEach(push); } catch { /* bad json */ }
  }
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const rels = (l: Record<string, string>) => (l.rel ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  // 2. apple-touch-icon, largest first
  links.filter((l) => rels(l).some((r) => r === "apple-touch-icon" || r === "apple-touch-icon-precomposed"))
    .sort((a, b) => maxSize(b.sizes) - maxSize(a.sizes)).forEach((l) => push(l.href));
  // 3. icon / shortcut icon (mask-icon is a different token and never matches), png first
  const isPng = (l: Record<string, string>) => (l.type ?? "").toLowerCase() === "image/png" || /\.png(\?|#|$)/i.test(l.href ?? "");
  links.filter((l) => rels(l).includes("icon"))
    .sort((a, b) => (Number(isPng(b)) - Number(isPng(a))) || (maxSize(b.sizes) - maxSize(a.sizes))).forEach((l) => push(l.href));
  // 4. /favicon.ico, 5. Google s2 fallback
  push(`${siteOrigin}/favicon.ico`);
  push(`${GOOGLE_FAVICON_PREFIX}domain=${new URL(siteOrigin).hostname}&sz=128`);
  return out;
}

// ---------- image validation by magic bytes ----------
// fromGoogle: the candidate is the Google s2 fallback → only a PNG of at least 48x48 counts.
export function sniffImage(b: Uint8Array, opts: { fromGoogle?: boolean } = {}): { ext: string; contentType: string } | null {
  if (b.length > MAX_IMAGE_BYTES) return null;
  const s = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length >= 24 && b[0] === 0x89 && s(1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const min = opts.fromGoogle ? 48 : 32;
    if (b.length < 200 || dv.getUint32(16) < min || dv.getUint32(20) < min) return null;
    return { ext: "png", contentType: "image/png" };
  }
  if (opts.fromGoogle) return null;
  if (b.length < 500) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", contentType: "image/jpeg" };
  if (s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return { ext: "webp", contentType: "image/webp" };
  if (s(0, 4) === "GIF8") return { ext: "gif", contentType: "image/gif" };
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return { ext: "ico", contentType: "image/x-icon" };
  return null; // SVG and anything else rejected
}

export function logoPath(brandId: string, ext: string): string {
  return `auto/${brandId}.${ext}`;
}

// ---------- one brand ----------
export type BrandResult = { brand_id: string; status: "saved" | "skipped_has_logo" | "invalid_site" | "not_found" | "no_website" | "storage_error"; logo_url?: string; source?: string; generic?: boolean };

// Per-call memo of the shared generic file upload (one upload per request/batch).
export type CallCtx = { generic?: Promise<string | null> };

async function writeGeneric(id: string, status: "not_found" | "invalid_site" | "no_website", deps: Deps, ctx: CallCtx): Promise<BrandResult> {
  ctx.generic ??= (async () => {
    const ok = await deps.upload(GENERIC_PATH, new TextEncoder().encode(GENERIC_LOGO_SVG), "image/svg+xml");
    return ok ? deps.publicUrl(GENERIC_PATH) : null;
  })();
  const url = await ctx.generic;
  if (!url) return { brand_id: id, status: "storage_error", generic: false };
  const changed = await deps.updateLogoIfEmpty(id, url);
  if (changed === 0) return { brand_id: id, status: "skipped_has_logo", generic: false }; // shared file is never removed
  return { brand_id: id, status, logo_url: url, generic: true };
}

export async function processBrand(brand: Brand, deps: Deps, ctx: CallCtx = {}): Promise<BrandResult> {
  const id = brand.id;
  try {
    if ((brand.logo_url ?? "") !== "") return { brand_id: id, status: "skipped_has_logo", generic: false };
    if ((brand.website ?? "").trim() === "") {
      if (brand.onboarding_completed_at == null) return { brand_id: id, status: "no_website", generic: false };
      return await writeGeneric(id, "no_website", deps, ctx);
    }
    const origin = normalizeWebsite(brand.website);
    if (!origin) return await writeGeneric(id, "invalid_site", deps, ctx);
    if (!(await isUrlAllowed(origin, deps))) return await writeGeneric(id, "invalid_site", deps, ctx);
    const home = await safeFetch(origin, deps);
    const html = home ? new TextDecoder().decode(home.bytes) : "";
    const candidates = extractCandidates(html, home?.finalUrl ?? origin, origin);
    for (const c of candidates) {
      const got = await safeFetch(c, deps, MAX_IMAGE_BYTES);
      if (!got) continue;
      const img = sniffImage(got.bytes, { fromGoogle: isGoogleFavicon(c) });
      if (!img) continue;
      const path = logoPath(id, img.ext);
      if (!(await deps.upload(path, got.bytes, img.contentType))) return { brand_id: id, status: "storage_error", generic: false };
      const url = deps.publicUrl(path);
      const changed = await deps.updateLogoIfEmpty(id, url);
      if (changed === 0) {
        // Remove only if the row does not now point at this same file.
        const now = await deps.getBrand(id);
        const current = now?.logo_url ?? "";
        if (current !== url && !current.includes(`/${BUCKET}/${path}`)) await deps.remove(path);
        return { brand_id: id, status: "skipped_has_logo", generic: false };
      }
      return { brand_id: id, status: "saved", logo_url: url, source: isGoogleFavicon(c) ? "google-favicon" : c, generic: false };
    }
    return await writeGeneric(id, "not_found", deps, ctx);
  } catch {
    return { brand_id: id, status: "not_found", generic: false };
  }
}

// ---------- access ----------
export async function canAccessBrand(callerId: string | null | undefined, brand: Brand, deps: Pick<Deps, "hasActiveAgencyLink">): Promise<boolean> {
  if (typeof callerId !== "string" || callerId === "") return false;
  if (typeof brand.user_id === "string" && brand.user_id !== "" && brand.user_id === callerId) return true;
  return await deps.hasActiveAgencyLink(callerId, brand.id);
}

const logResult = (r: BrandResult) =>
  console.log(`fetch-brand-logo brand=${r.brand_id} status=${r.status} generic=${r.generic === true} source=${r.source ?? "-"}`);

// ---------- HTTP handler ----------
const Uuid = z.string().uuid();
const BodySchema = z.union([
  z.object({ brand_id: Uuid }).strict(),
  z.object({
    backfill: z.literal(true),
    limit: z.number().int().min(1).optional(),
    dry_run: z.boolean().optional(),
    after: Uuid.optional(),
  }).strict(),
]);

export async function handle(req: Request, deps: Deps, cors: Record<string, string>): Promise<Response> {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { ok: false, reason: "method_not_allowed" });

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json(401, { ok: false, reason: "unauthorized" });
  const callerId = await deps.verifyJwt(auth.slice(7));
  if (!callerId) return json(401, { ok: false, reason: "unauthorized" });

  let raw: unknown;
  try { raw = await req.json(); } catch { return json(400, { ok: false, reason: "invalid_body" }); }
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) return json(400, { ok: false, reason: "invalid_body", errors: parsed.error.flatten() });
  const body = parsed.data;

  if ("brand_id" in body) {
    const brand = await deps.getBrand(body.brand_id);
    if (!brand) return json(403, { ok: false, reason: "forbidden" }); // do not reveal existence
    if (!(await canAccessBrand(callerId, brand, deps))) return json(403, { ok: false, reason: "forbidden" });
    const r = await processBrand(brand, deps, {});
    logResult(r);
    return json(200, { ok: true, ...r });
  }

  if (!(await deps.isAdmin(callerId))) return json(403, { ok: false, reason: "forbidden" });
  const limit = Math.min(body.limit ?? 10, 25);
  const after = body.after ?? null;
  const batch = await deps.listEligible(after, limit);
  const last = batch.length ? batch[batch.length - 1].id : null;
  const remaining = await deps.countEligible(last ?? after);
  const next_cursor = last && remaining > 0 ? last : null;

  if (body.dry_run) {
    const total_eligible = await deps.countEligible(after);
    return json(200, {
      ok: true, dry_run: true, total_eligible, next_cursor, remaining,
      brands: batch.map((b) => ({ brand_id: b.id, website: b.website, normalized: normalizeWebsite(b.website) })),
    });
  }
  const results: BrandResult[] = [];
  const ctx: CallCtx = {};
  for (const b of batch) { const r = await processBrand(b, deps, ctx); logResult(r); results.push(r); } // processBrand never throws
  return json(200, { ok: true, processed: results.length, next_cursor, remaining, results });
}
