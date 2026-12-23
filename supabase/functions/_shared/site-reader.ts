export const HOME_THIN_WORDS = 300;
export const MAX_INTERNAL_PAGES = 2;
export const HOME_MAX_WORDS = 1200;
export const INTERNAL_MAX_WORDS = 800;
export const CACHE_TTL_HOURS = 24;
export const RULE_VERSION = "home-first-v1";

const FIRECRAWL_SCRAPE_URL = "https://api.firecrawl.dev/v2/scrape";
const MIN_HOME_CHARACTERS = 200;
const SCRAPE_TIMEOUT_MS = 25_000;
const RATE_LIMIT_RETRY_MS = 2_000;

export type SiteReadStatus =
  | "ok"
  | "insufficient"
  | "inaccessible"
  | "busy"
  | "invalid_url";
export type SiteReadRule = "home_only" | "home_plus_internal";

export interface SiteReadPage {
  url: string;
  kind: "home" | "internal";
  words: number;
  markdown: string;
  error?: string;
}

export interface SiteReadResult {
  status: SiteReadStatus;
  rule: SiteReadRule;
  rule_version: typeof RULE_VERSION;
  pages: SiteReadPage[];
  home_words: number;
  total_words: number;
  content_hash: string;
  read_at: string;
  credits_estimated: number;
  cached: boolean;
}

export interface SiteReadRow {
  normalized_origin: string;
  status: SiteReadStatus;
  rule: SiteReadRule;
  rule_version: typeof RULE_VERSION;
  home_words: number;
  total_words: number;
  content_hash: string;
  pages: SiteReadPage[];
  credits_estimated: number;
  read_at: string;
}

interface SiteReadQuery {
  eq(column: string, value: string): SiteReadQuery;
  gte(column: string, value: string): SiteReadQuery;
  order(column: string, options: { ascending: boolean }): SiteReadQuery;
  limit(count: number): SiteReadQuery;
  maybeSingle(): Promise<{ data: SiteReadRow | null; error: unknown | null }>;
}

export interface SiteReadsDatabase {
  from(table: "site_reads"): {
    select(columns: string): SiteReadQuery;
    insert(row: SiteReadRow): Promise<{ error: unknown | null }>;
  };
}

export interface ReadSiteOptions {
  fetch?: typeof fetch;
  firecrawlKey?: string;
  database?: SiteReadsDatabase;
  now?: () => Date;
  sleep?: (milliseconds: number) => Promise<void>;
  logger?: Pick<Console, "error">;
}

type ScrapeSuccess = {
  ok: true;
  markdown: string;
  links: FirecrawlLink[];
};

type ScrapeFailure = {
  ok: false;
  error: string;
  busy: boolean;
};

type ScrapeOutcome = ScrapeSuccess | ScrapeFailure;
type FirecrawlLink = string | {
  url?: unknown;
  title?: unknown;
  description?: unknown;
  text?: unknown;
  anchor?: unknown;
};

function normalizeOrigin(input: string): string | null {
  try {
    const withScheme = /^https?:\/\//i.test(input.trim())
      ? input.trim()
      : `https://${input.trim()}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
    const bareHostname = hostname.replace(/^\[|\]$/g, "");
    const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(bareHostname);
    const isIpv6 = bareHostname.includes(":");
    if (
      !hostname || hostname === "localhost" || isIpv4 || isIpv6 ||
      !hostname.includes(".") || hostname.endsWith(".local") ||
      hostname.endsWith(".internal") || hostname.endsWith(".localhost")
    ) return null;
    if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
      return null;
    }

    parsed.hash = "";
    return parsed.origin;
  } catch {
    return null;
  }
}

function usefulText(markdown: string): string {
  return markdown
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<https?:\/\/[^>]+>/gi, " ")
    .replace(/https?:\/\/[^\s)]+/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-+*]|\d+[.)])\s+/gm, " ")
    .replace(/[`*_~#[\]|]/g, " ")
    .replace(/\\([\\`*_{}\[\]()#+\-.!])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(markdown: string): number {
  const text = usefulText(markdown);
  if (!text) return 0;
  return text.split(" ").filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

function clipWords(markdown: string, maximum: number): string {
  const trimmed = markdown.trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/).slice(0, maximum).join(" ");
}

async function sha256(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

function comparableHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
}

const FILE_EXTENSION =
  /\.(?:pdf|jpe?g|png|gif|webp|svg|zip|rar|7z|docx?|xlsx?|pptx?|csv|xml|mp[34]|mov|avi)$/i;
const EXCLUDED_PATH =
  /(?:^|\/)(?:login|log-in|signin|sign-in|entrar|carrinho|cart|checkout|privacidade|privacy|termos|terms|blog)(?:\/|$)/i;

const INTERNAL_PRIORITIES = [
  /(?:sobre|quem[\s-]+somos|institucional|about(?:[\s-]+us)?|company)/i,
  /(?:produtos?|servi[cç]os?|solu[cç][oõ]es|planos?|card[aá]pio|products?|services?|solutions?|pricing|menu)/i,
  /(?:contato|fale[\s-]+conosco|contact)/i,
];

function selectInternalLinks(links: FirecrawlLink[], origin: string): string[] {
  const homeHostname = comparableHostname(new URL(origin).hostname);
  const candidates: Array<{ url: string; priority: number; position: number }> =
    [];
  const seen = new Set<string>();

  links.forEach((entry, position) => {
    const rawUrl = typeof entry === "string"
      ? entry
      : typeof entry.url === "string"
      ? entry.url
      : "";
    if (!rawUrl) return;

    try {
      const parsed = new URL(rawUrl, origin);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
      if (comparableHostname(parsed.hostname) !== homeHostname) return;
      if (parsed.port && parsed.port !== "80" && parsed.port !== "443") return;

      parsed.hash = "";
      parsed.search = "";
      parsed.pathname =
        parsed.pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
      const normalized = parsed.toString();
      const path = parsed.pathname.toLowerCase();
      const dedupeKey = `${
        comparableHostname(parsed.hostname)
      }${parsed.pathname}`;
      if (
        path === "/" || FILE_EXTENSION.test(path) || EXCLUDED_PATH.test(path) ||
        seen.has(dedupeKey)
      ) return;

      const anchor = typeof entry === "string"
        ? ""
        : [entry.title, entry.description, entry.text, entry.anchor]
          .filter((value): value is string => typeof value === "string")
          .join(" ");
      const haystack = `${decodeURIComponent(path)} ${anchor}`;
      const priority = INTERNAL_PRIORITIES.findIndex((pattern) =>
        pattern.test(haystack)
      );
      if (priority === -1) return;

      seen.add(dedupeKey);
      candidates.push({ url: normalized, priority, position });
    } catch {
      // Ignore malformed and non-URL entries returned by the provider.
    }
  });

  return candidates
    .sort((left, right) =>
      left.priority - right.priority || left.position - right.position
    )
    .slice(0, MAX_INTERNAL_PAGES)
    .map((candidate) => candidate.url);
}

function emptyResult(
  status: SiteReadStatus,
  readAt: string,
  hash: string,
  error?: string,
  url = "",
  credits = error ? 1 : 0,
): SiteReadResult {
  return {
    status,
    rule: "home_only",
    rule_version: RULE_VERSION,
    pages: error ? [{ url, kind: "home", words: 0, markdown: "", error }] : [],
    home_words: 0,
    total_words: 0,
    content_hash: hash,
    read_at: readAt,
    credits_estimated: credits,
    cached: false,
  };
}

async function scrape(
  url: string,
  apiKey: string,
  fetchFn: typeof fetch,
  sleep: (milliseconds: number) => Promise<void>,
): Promise<ScrapeOutcome> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SCRAPE_TIMEOUT_MS);
    try {
      const response = await fetchFn(FIRECRAWL_SCRAPE_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url,
          formats: ["markdown", "links"],
          onlyMainContent: true,
        }),
        signal: controller.signal,
      });
      const rawBody = await response.text();
      let payload: {
        success?: boolean;
        error?: unknown;
        data?: { markdown?: unknown; links?: unknown };
        markdown?: unknown;
        links?: unknown;
      } | null = null;
      try {
        payload = JSON.parse(rawBody || "{}");
      } catch {
        // A non-JSON error body is classified below without hiding HTTP failures.
      }
      const providerError =
        payload?.success === false && typeof payload.error === "string"
          ? payload.error
          : "";
      const isErrorBody = !response.ok || payload?.success === false ||
        payload === null;
      const isRateLimited = response.status === 429 ||
        (isErrorBody && /rate[ _-]?limit/i.test(providerError || rawBody));
      if (isRateLimited) {
        if (attempt === 0) {
          await sleep(RATE_LIMIT_RETRY_MS);
          continue;
        }
        return { ok: false, error: "rate_limited", busy: true };
      }
      if (!response.ok) {
        return { ok: false, error: `http_${response.status}`, busy: false };
      }
      if (!payload) return { ok: false, error: "invalid_json", busy: false };

      if (payload.success === false) {
        return {
          ok: false,
          error: typeof payload.error === "string"
            ? payload.error
            : "scrape_failed",
          busy: false,
        };
      }
      const markdown = typeof payload.data?.markdown === "string"
        ? payload.data.markdown
        : typeof payload.markdown === "string"
        ? payload.markdown
        : "";
      const rawLinks = payload.data?.links ?? payload.links;
      const links = Array.isArray(rawLinks) ? rawLinks as FirecrawlLink[] : [];
      return { ok: true, markdown, links };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        busy: false,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
  return { ok: false, error: "rate_limited", busy: true };
}

async function findCached(
  database: SiteReadsDatabase | undefined,
  origin: string,
  now: Date,
  logger: Pick<Console, "error">,
): Promise<SiteReadResult | null> {
  if (!database) return null;
  try {
    const since = new Date(now.getTime() - CACHE_TTL_HOURS * 60 * 60 * 1000)
      .toISOString();
    const { data, error } = await database.from("site_reads").select("*")
      .eq("normalized_origin", origin)
      .eq("status", "ok")
      .gte("read_at", since)
      .order("read_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!data || !Array.isArray(data.pages)) return null;
    return {
      status: "ok",
      rule: data.rule,
      rule_version: data.rule_version,
      pages: data.pages,
      home_words: data.home_words,
      total_words: data.total_words,
      content_hash: data.content_hash,
      read_at: data.read_at,
      credits_estimated: data.credits_estimated,
      cached: true,
    };
  } catch (error) {
    logger.error("site-reader cache read failed", error);
    return null;
  }
}

async function writeCache(
  database: SiteReadsDatabase | undefined,
  origin: string,
  result: SiteReadResult,
  logger: Pick<Console, "error">,
): Promise<void> {
  if (!database || result.status !== "ok") return;
  try {
    const row: SiteReadRow = {
      normalized_origin: origin,
      status: result.status,
      rule: result.rule,
      rule_version: result.rule_version,
      home_words: result.home_words,
      total_words: result.total_words,
      content_hash: result.content_hash,
      pages: result.pages,
      credits_estimated: result.credits_estimated,
      read_at: result.read_at,
    };
    const { error } = await database.from("site_reads").insert(row);
    if (error) throw error;
  } catch (error) {
    logger.error("site-reader cache write failed", error);
  }
}

export async function readSite(
  url: string,
  options: ReadSiteOptions = {},
): Promise<SiteReadResult> {
  const fetchFn = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ??
    ((milliseconds: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
  const logger = options.logger ?? console;
  const readAt = now().toISOString();
  const emptyHash = await sha256("");
  const origin = normalizeOrigin(url);
  if (!origin) return emptyResult("invalid_url", readAt, emptyHash);

  const cached = await findCached(options.database, origin, now(), logger);
  if (cached) return cached;

  const apiKey = options.firecrawlKey ?? "";
  if (!apiKey) {
    return emptyResult(
      "inaccessible",
      readAt,
      emptyHash,
      "missing_firecrawl_key",
      origin,
      0,
    );
  }

  const pages: SiteReadPage[] = [];
  let credits = 0;
  credits += 1;
  const home = await scrape(origin, apiKey, fetchFn, sleep);
  if (!home.ok) {
    return emptyResult(
      home.busy ? "busy" : "inaccessible",
      readAt,
      emptyHash,
      home.error,
      origin,
    );
  }

  const homeWords = countWords(home.markdown);
  pages.push({
    url: origin,
    kind: "home",
    words: homeWords,
    markdown: clipWords(home.markdown, HOME_MAX_WORDS),
  });

  let rule: SiteReadRule = "home_only";
  if (homeWords < HOME_THIN_WORDS) {
    const internalLinks = selectInternalLinks(home.links, origin);
    if (internalLinks.length > 0) rule = "home_plus_internal";
    for (const internalUrl of internalLinks) {
      credits += 1;
      const internal = await scrape(internalUrl, apiKey, fetchFn, sleep);
      if (!internal.ok) {
        pages.push({
          url: internalUrl,
          kind: "internal",
          words: 0,
          markdown: "",
          error: internal.error,
        });
        continue;
      }
      pages.push({
        url: internalUrl,
        kind: "internal",
        words: countWords(internal.markdown),
        markdown: clipWords(internal.markdown, INTERNAL_MAX_WORDS),
      });
    }
  }

  const internalProducedText = pages.some((page) =>
    page.kind === "internal" && page.words > 0
  );
  const homeCharacters = usefulText(home.markdown).length;
  const status: SiteReadStatus =
    homeCharacters < MIN_HOME_CHARACTERS && !internalProducedText
      ? "insufficient"
      : "ok";
  const result: SiteReadResult = {
    status,
    rule,
    rule_version: RULE_VERSION,
    pages,
    home_words: homeWords,
    total_words: pages.reduce((total, page) => total + page.words, 0),
    content_hash: await sha256(pages.map((page) => page.markdown).join("")),
    read_at: readAt,
    credits_estimated: credits,
    cached: false,
  };
  await writeCache(options.database, origin, result, logger);
  return result;
}
