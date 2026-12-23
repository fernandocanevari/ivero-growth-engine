// deno-lint-ignore-file no-import-prefix
import {
  assert,
  assertEquals,
  assertNotEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  CACHE_TTL_HOURS,
  HOME_MAX_WORDS,
  HOME_THIN_WORDS,
  INTERNAL_MAX_WORDS,
  MAX_INTERNAL_PAGES,
  readSite,
  RULE_VERSION,
  type SiteReadResult,
  type SiteReadRow,
  type SiteReadsDatabase,
} from "./site-reader.ts";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const ORIGIN = "https://example.com";

function words(count: number, prefix = "word"): string {
  return Array.from({ length: count }, (_, index) => `${prefix}${index}`).join(
    " ",
  );
}

function scrapeResponse(markdown: string, links: unknown[] = []): Response {
  return new Response(
    JSON.stringify({ success: true, data: { markdown, links } }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

type RequestRecord = {
  url: string;
  body: { url: string; formats: string[]; onlyMainContent: boolean };
};

function mockFetch(
  handler: (url: string, call: number) => Response | Promise<Response>,
) {
  const requests: RequestRecord[] = [];
  const fetchFn =
    (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as RequestRecord["body"];
      requests.push({ url: body.url, body });
      return await handler(body.url, requests.length);
    }) as typeof fetch;
  return { fetchFn, requests };
}

function testOptions(
  fetchFn: typeof fetch,
  database?: SiteReadsDatabase,
  sleep?: (ms: number) => Promise<void>,
) {
  return {
    fetch: fetchFn,
    firecrawlKey: "test-key",
    database,
    now: () => new Date(NOW),
    sleep: sleep ?? (() => Promise.resolve()),
    logger: { error: () => {} },
  };
}

function cachedRow(readAt: string): SiteReadRow {
  return {
    normalized_origin: ORIGIN,
    status: "ok",
    rule: "home_only",
    rule_version: RULE_VERSION,
    home_words: 300,
    total_words: 300,
    content_hash: "cached-hash",
    pages: [{ url: ORIGIN, kind: "home", words: 300, markdown: words(300) }],
    credits_estimated: 1,
    read_at: readAt,
  };
}

class FakeDatabase implements SiteReadsDatabase {
  rows: SiteReadRow[];
  selectCalls = 0;
  insertCalls = 0;
  readError: unknown = null;
  writeError: unknown = null;

  constructor(rows: SiteReadRow[] = []) {
    this.rows = rows;
  }

  from(table: "site_reads") {
    assertEquals(table, "site_reads");
    return {
      select: (_columns: string) => {
        this.selectCalls += 1;
        let matches = [...this.rows];
        let maximum = Number.POSITIVE_INFINITY;
        const query = {
          eq(column: string, value: string) {
            matches = matches.filter((row) =>
              String(row[column as keyof SiteReadRow]) === value
            );
            return query;
          },
          gte(column: string, value: string) {
            matches = matches.filter((row) =>
              String(row[column as keyof SiteReadRow]) >= value
            );
            return query;
          },
          order(column: string, options: { ascending: boolean }) {
            const key = column as keyof SiteReadRow;
            matches.sort((left, right) =>
              String(left[key]).localeCompare(String(right[key])) *
              (options.ascending ? 1 : -1)
            );
            return query;
          },
          limit(count: number) {
            maximum = count;
            return query;
          },
          maybeSingle: () =>
            Promise.resolve({
              data: this.readError
                ? null
                : matches.slice(0, maximum)[0] ?? null,
              error: this.readError,
            }),
        };
        return query;
      },
      insert: (row: SiteReadRow) => {
        this.insertCalls += 1;
        if (!this.writeError) this.rows.push(row);
        return Promise.resolve({ error: this.writeError });
      },
    };
  }
}

Deno.test("invalid URLs are rejected without fetching", async () => {
  const invalid = [
    "http://localhost",
    "http://127.0.0.1",
    "http://10.0.0.4",
    "http://[::1]",
    "https://intranet",
    "http://example.com:8080",
    "ftp://example.com",
    "https://example.local",
    "https://example.internal",
    "https://example.localhost",
  ];
  const { fetchFn, requests } = mockFetch(() => {
    throw new Error("must not fetch");
  });
  for (const input of invalid) {
    const result = await readSite(input, testOptions(fetchFn));
    assertEquals(result.status, "invalid_url");
    assertEquals(result.credits_estimated, 0);
    assertEquals(result.pages, []);
  }
  assertEquals(requests.length, 0);
});

Deno.test("normalization adds HTTPS, keeps the origin, and strips fragments", async () => {
  const { fetchFn, requests } = mockFetch(() => scrapeResponse(words(300)));
  const result = await readSite(
    "example.com/a/path#section",
    testOptions(fetchFn),
  );
  assertEquals(result.status, "ok");
  assertEquals(requests[0].body.url, ORIGIN);
  assertEquals(result.pages[0].url, ORIGIN);
  assertEquals(requests[0].body, {
    url: ORIGIN,
    formats: ["markdown", "links"],
    onlyMainContent: true,
  });
});

Deno.test("a home with 300 useful words stops after one scrape", async () => {
  const { fetchFn, requests } = mockFetch(() =>
    scrapeResponse(words(HOME_THIN_WORDS), [`${ORIGIN}/sobre`])
  );
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.status, "ok");
  assertEquals(result.rule, "home_only");
  assertEquals(result.home_words, 300);
  assertEquals(result.credits_estimated, 1);
  assertEquals(requests.length, 1);
});

Deno.test("a thin home reads at most two internal pages in priority order", async () => {
  const links = [`${ORIGIN}/contato`, `${ORIGIN}/servicos`, `${ORIGIN}/sobre`];
  const { fetchFn, requests } = mockFetch((url) =>
    scrapeResponse(
      url === ORIGIN ? words(80) : words(40),
      url === ORIGIN ? links : [],
    )
  );
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.rule, "home_plus_internal");
  assertEquals(requests.map((request) => request.url), [
    ORIGIN,
    `${ORIGIN}/sobre`,
    `${ORIGIN}/servicos`,
  ]);
  assertEquals(result.pages.map((page) => page.kind), [
    "home",
    "internal",
    "internal",
  ]);
  assertEquals(result.credits_estimated, 3);
  assertEquals(MAX_INTERNAL_PAGES, 2);
});

Deno.test("English anchor text participates in internal-page priority", async () => {
  const links = [
    { url: `${ORIGIN}/team-contact`, text: "Contact us" },
    { url: `${ORIGIN}/team-background`, text: "About us" },
  ];
  const { fetchFn, requests } = mockFetch((url) =>
    scrapeResponse(
      url === ORIGIN ? words(80) : words(40),
      url === ORIGIN ? links : [],
    )
  );
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.rule, "home_plus_internal");
  assertEquals(requests.map((request) => request.url), [
    ORIGIN,
    `${ORIGIN}/team-background`,
    `${ORIGIN}/team-contact`,
  ]);
});

Deno.test("internal links filter hosts, files, utility pages, duplicates, and excess pages", async () => {
  const links = [
    "https://outside.example.org/sobre",
    "https://www.example.com/sobre",
    `${ORIGIN}/sobre?utm_source=duplicate`,
    `${ORIGIN}/sobre/#team`,
    `${ORIGIN}/produtos/catalogo.pdf`,
    `${ORIGIN}/privacidade`,
    `${ORIGIN}/terms`,
    `${ORIGIN}/blog/a-post`,
    `${ORIGIN}/?utm_source=home-only`,
    `${ORIGIN}/produtos`,
    `${ORIGIN}/contato`,
  ];
  const { fetchFn, requests } = mockFetch((url) =>
    scrapeResponse(
      url === ORIGIN ? words(80) : words(40),
      url === ORIGIN ? links : [],
    )
  );
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.status, "ok");
  assertEquals(requests.map((request) => request.url), [
    ORIGIN,
    "https://www.example.com/sobre",
    `${ORIGIN}/produtos`,
  ]);
  assertEquals(result.pages.length, 3);
});

Deno.test("a failing internal page is recorded and does not fail the read", async () => {
  const { fetchFn } = mockFetch((url) => {
    if (url === ORIGIN) {
      return scrapeResponse(words(80, "home"), [
        `${ORIGIN}/sobre`,
        `${ORIGIN}/servicos`,
      ]);
    }
    if (url.endsWith("/sobre")) {
      return new Response("unavailable", { status: 500 });
    }
    return scrapeResponse(words(30, "internal"));
  });
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.status, "ok");
  assertEquals(result.pages.length, 3);
  assertEquals(result.pages[1].error, "http_500");
  assertEquals(result.pages[1].words, 0);
  assertEquals(result.total_words, 110);
});

Deno.test("home failure returns inaccessible without a retry", async () => {
  const { fetchFn, requests } = mockFetch(() =>
    new Response("missing", { status: 404 })
  );
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.status, "inaccessible");
  assertEquals(result.pages[0].error, "http_404");
  assertEquals(result.credits_estimated, 1);
  assertEquals(requests.length, 1);
});

Deno.test("429 waits two seconds, retries once, then returns busy", async () => {
  const sleeps: number[] = [];
  const { fetchFn, requests } = mockFetch(() =>
    new Response("limited", { status: 429 })
  );
  const result = await readSite(
    ORIGIN,
    testOptions(fetchFn, undefined, (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    }),
  );
  assertEquals(result.status, "busy");
  assertNotEquals(result.status, "inaccessible");
  assertEquals(requests.length, 2);
  assertEquals(sleeps, [2000]);
});

Deno.test("a Firecrawl rate-limit body follows the same single-retry path", async () => {
  const sleeps: number[] = [];
  const { fetchFn, requests } = mockFetch(() =>
    new Response(
      JSON.stringify({ success: false, error: "Rate limit exceeded" }),
      { status: 200 },
    )
  );
  const result = await readSite(
    ORIGIN,
    testOptions(fetchFn, undefined, (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    }),
  );
  assertEquals(result.status, "busy");
  assertEquals(requests.length, 2);
  assertEquals(sleeps, [2000]);
});

Deno.test("successful page text mentioning rate limit is not a provider error", async () => {
  const markdown = `${words(300)} Rate limit policies explained.`;
  const { fetchFn, requests } = mockFetch(() => scrapeResponse(markdown));
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.status, "ok");
  assertEquals(requests.length, 1);
});

Deno.test("requests never include JSON, Question, or Highlight formats", async () => {
  const { fetchFn, requests } = mockFetch(() => scrapeResponse(words(300)));
  await readSite(ORIGIN, testOptions(fetchFn));
  for (const request of requests) {
    assertEquals(request.body.formats, ["markdown", "links"]);
    assertEquals(request.body.onlyMainContent, true);
    assertEquals(Object.keys(request.body).sort(), [
      "formats",
      "onlyMainContent",
      "url",
    ]);
  }
});

Deno.test("a cache hit within 24 hours makes zero fetches and returns cached true", async () => {
  const database = new FakeDatabase([
    cachedRow(new Date(NOW.getTime() - 60 * 60 * 1000).toISOString()),
  ]);
  const { fetchFn, requests } = mockFetch(() => {
    throw new Error("must not fetch");
  });
  const result = await readSite(ORIGIN, testOptions(fetchFn, database));
  assertEquals(result.cached, true);
  assertEquals(result.content_hash, "cached-hash");
  assertEquals(requests.length, 0);
  assertEquals(database.insertCalls, 0);
  assertEquals(CACHE_TTL_HOURS, 24);
});

Deno.test("a cache row expired at 24 hours plus one minute triggers a new read", async () => {
  const expiredAt = new Date(
    NOW.getTime() - (CACHE_TTL_HOURS * 60 + 1) * 60 * 1000,
  ).toISOString();
  const database = new FakeDatabase([cachedRow(expiredAt)]);
  const { fetchFn, requests } = mockFetch(() =>
    scrapeResponse(words(300, "fresh"))
  );
  const result = await readSite(ORIGIN, testOptions(fetchFn, database));
  assertEquals(result.cached, false);
  assertEquals(requests.length, 1);
  assertEquals(database.insertCalls, 1);
  assertNotEquals(result.content_hash, "cached-hash");
});

Deno.test("only ok reads are written to the cache", async () => {
  const insufficientDatabase = new FakeDatabase();
  const insufficientFetch = mockFetch(() => scrapeResponse("Too short"));
  const insufficient = await readSite(
    ORIGIN,
    testOptions(insufficientFetch.fetchFn, insufficientDatabase),
  );
  assertEquals(insufficient.status, "insufficient");
  assertEquals(insufficientDatabase.insertCalls, 0);

  const failureDatabase = new FakeDatabase();
  const failureFetch = mockFetch(() => new Response("error", { status: 500 }));
  const failure = await readSite(
    ORIGIN,
    testOptions(failureFetch.fetchFn, failureDatabase),
  );
  assertEquals(failure.status, "inaccessible");
  assertEquals(failureDatabase.insertCalls, 0);

  const okDatabase = new FakeDatabase();
  const okFetch = mockFetch(() => scrapeResponse(words(300)));
  const ok = await readSite(ORIGIN, testOptions(okFetch.fetchFn, okDatabase));
  assertEquals(ok.status, "ok");
  assertEquals(okDatabase.insertCalls, 1);
});

Deno.test("cache read and write errors do not break a read", async () => {
  const database = new FakeDatabase();
  database.readError = new Error("read unavailable");
  database.writeError = new Error("write unavailable");
  const { fetchFn, requests } = mockFetch(() => scrapeResponse(words(300)));
  const result = await readSite(ORIGIN, testOptions(fetchFn, database));
  assertEquals(result.status, "ok");
  assertEquals(result.cached, false);
  assertEquals(requests.length, 1);
  assertEquals(database.insertCalls, 1);
});

Deno.test("content hash is stable for equal content and changes with content", async () => {
  const firstFetch = mockFetch(() => scrapeResponse(words(300, "same")));
  const secondFetch = mockFetch(() => scrapeResponse(words(300, "same")));
  const changedFetch = mockFetch(() => scrapeResponse(words(300, "changed")));
  const first = await readSite(ORIGIN, testOptions(firstFetch.fetchFn));
  const second = await readSite(ORIGIN, testOptions(secondFetch.fetchFn));
  const changed = await readSite(ORIGIN, testOptions(changedFetch.fetchFn));
  assertEquals(first.content_hash, second.content_hash);
  assertNotEquals(first.content_hash, changed.content_hash);
  assertEquals(first.content_hash.length, 64);
});

Deno.test("home markdown is clipped at 1200 words", async () => {
  const { fetchFn } = mockFetch(() => scrapeResponse(words(1300, "home")));
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.home_words, 1300);
  assertEquals(result.pages[0].markdown.split(/\s+/).length, HOME_MAX_WORDS);
  assertEquals(result.pages[0].markdown.split(/\s+/).at(-1), "home1199");
});

Deno.test("internal markdown is clipped at 800 words", async () => {
  const { fetchFn } = mockFetch((url) =>
    scrapeResponse(
      url === ORIGIN ? words(80) : words(900, "inside"),
      url === ORIGIN ? [`${ORIGIN}/sobre`] : [],
    )
  );
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.pages[1].words, 900);
  assertEquals(
    result.pages[1].markdown.split(/\s+/).length,
    INTERNAL_MAX_WORDS,
  );
  assertEquals(result.pages[1].markdown.split(/\s+/).at(-1), "inside799");
});

Deno.test("word counting ignores markdown, link URLs, images, and HTML", async () => {
  const markdown =
    "# Title\n\n[Example](https://example.com/path) and https://example.com ![alt text](https://example.com/a.png)\n<div>Content</div>\n***\n- Item";
  const { fetchFn } = mockFetch(() => scrapeResponse(markdown));
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.home_words, 5);
  assertEquals(result.status, "insufficient");
});

Deno.test("a short home with no usable internal links is insufficient", async () => {
  const { fetchFn, requests } = mockFetch(() =>
    scrapeResponse("Short text", ["https://outside.example.org/sobre"])
  );
  const result = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.status, "insufficient");
  assertEquals(result.rule, "home_only");
  assertEquals(requests.length, 1);
});

Deno.test("successful results expose the complete versioned shape", async () => {
  const { fetchFn } = mockFetch(() => scrapeResponse(words(300)));
  const result: SiteReadResult = await readSite(ORIGIN, testOptions(fetchFn));
  assertEquals(result.rule_version, "home-first-v1");
  assertEquals(result.read_at, NOW.toISOString());
  assertEquals(result.cached, false);
  assertEquals(result.total_words, result.home_words);
  assert(result.pages.every((page) => typeof page.markdown === "string"));
});
