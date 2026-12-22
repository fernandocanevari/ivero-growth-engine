import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildPrompt, runChatGpt, type QueryContext } from "./vitrine-engines.ts";
import { executeVitrineQuery } from "./vitrine-execute.ts";

const ctx: QueryContext = {
  pergunta: "Onde comprar um tênis?",
  pais: "BR",
  idioma: "pt-BR",
  regiao: "São Paulo",
};

async function withMockEnv(values: Record<string, string>, fn: () => Promise<void>) {
  const previous = new Map(Object.keys(values).map((key) => [key, Deno.env.get(key)]));
  for (const [key, value] of Object.entries(values)) Deno.env.set(key, value);
  try {
    await fn();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

async function withMockFetch(
  mock: (url: string, init?: RequestInit) => Response | Promise<Response>,
  fn: () => Promise<void>,
) {
  const original = globalThis.fetch;
  globalThis.fetch = ((input: any, init?: RequestInit) => Promise.resolve(mock(String(input), init))) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("Vitrine ChatGPT defaults to Luna with the validated Responses request and minimum search cost", async () => {
  await withMockEnv({ key_Open_IA: "unit-test-only" }, async () => {
    let request: any;
    await withMockFetch((_url, init) => {
      request = JSON.parse(String(init?.body));
      return Response.json({
        usage: { input_tokens: 1_000_000, output_tokens: 500_000 },
        output: [{ type: "message", content: [{ text: "Resposta visível", annotations: [] }] }],
      });
    }, async () => {
      const result = await runChatGpt(ctx);
      assertEquals(request, {
        model: "gpt-6-luna",
        input: buildPrompt(ctx, "chatgpt"),
        tools: [{
          type: "web_search",
          user_location: { type: "approximate", country: "BR", city: "São Paulo" },
        }],
        max_output_tokens: 2500,
        reasoning: { effort: "low" },
      });
      assertEquals(result.status, "ok");
      assertEquals(result.resposta_texto, "Resposta visível");
      assertEquals(result.custo_usd, 0.36);
      assertEquals(result.model_version, "gpt-6-luna");
    });
  });
});

Deno.test("Vitrine Luna charges every reported web search call", async () => {
  await withMockEnv({ key_Open_IA: "unit-test-only" }, async () => {
    await withMockFetch(() => Response.json({
      usage: { input_tokens: 2_000_000, output_tokens: 1_000_000 },
      output: [
        { type: "web_search_call" },
        { type: "web_search_call" },
        { type: "message", content: [{ text: "Duas buscas", annotations: [] }] },
      ],
    }), async () => {
      const result = await runChatGpt(ctx);
      assertEquals(result.status, "ok");
      assertEquals(result.custo_usd, 0.72);
      assertEquals(result.model_version, "gpt-6-luna");
    });
  });
});

Deno.test("Vitrine legacy option sends the exact gpt-4o-mini request and keeps its cost formula", async () => {
  await withMockEnv({ key_Open_IA: "unit-test-only" }, async () => {
    let request: any;
    await withMockFetch((_url, init) => {
      request = JSON.parse(String(init?.body));
      return Response.json({
        usage: { input_tokens: 1_000_000, output_tokens: 500_000 },
        output: [{ type: "message", content: [{ text: "Legado", annotations: [] }] }],
      });
    }, async () => {
      const result = await runChatGpt(ctx, undefined, { model: "gpt-4o-mini" });
      assertEquals(request, {
        model: "gpt-4o-mini",
        input: buildPrompt(ctx, "chatgpt"),
        tools: [{
          type: "web_search",
          user_location: { type: "approximate", country: "BR", city: "São Paulo" },
        }],
        max_output_tokens: 1500,
      });
      assertEquals(result.status, "ok");
      assertEquals(result.custo_usd, 0.46);
      assertEquals(result.model_version, "gpt-4o-mini");
    });
  });
});

Deno.test("Vitrine Luna treats an empty visible answer as an error while retaining usage cost", async () => {
  await withMockEnv({ key_Open_IA: "unit-test-only" }, async () => {
    await withMockFetch(() => Response.json({
      status: "incomplete",
      usage: { input_tokens: 1_000, output_tokens: 200 },
      output: [{ type: "web_search_call" }, { type: "reasoning" }],
    }), async () => {
      const result = await runChatGpt(ctx);
      assertEquals(result.status, "erro");
      assertEquals(result.resposta_texto, "");
      assertEquals(result.erro_msg, "resposta vazia");
      assertEquals(result.custo_usd, 0.0102);
      assertEquals(result.model_version, "gpt-6-luna");
    });
  });
});

Deno.test("vitrine-execute persists ChatGPT model_version and null for the other engines", async () => {
  const runs: any[] = [];
  const admin = {
    from(table: string) {
      if (table === "brand_settings") {
        const query: any = {
          select: () => query,
          eq: () => query,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        };
        return query;
      }
      if (table === "vitrine_runs") {
        const query: any = {
          insert: (value: any) => { runs.push(value); return query; },
          select: () => query,
          single: () => Promise.resolve({ data: { id: `run-${runs.length}` }, error: null }),
        };
        return query;
      }
      if (table === "vitrine_citations") {
        return { insert: () => Promise.resolve({ error: null }) };
      }
      if (table === "vitrine_queries") {
        return { update: () => ({ eq: () => Promise.resolve({ error: null }) }) };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  };

  await withMockEnv({
    key_Open_IA: "unit-test-only",
    Key_gemini: "unit-test-only",
    ANTHROPIC_API_KEY: "unit-test-only",
  }, async () => {
    await withMockFetch((url) => {
      if (url.includes("api.openai.com")) {
        return Response.json({
          usage: { input_tokens: 100, output_tokens: 50 },
          output: [{ type: "message", content: [{ text: "ChatGPT", annotations: [] }] }],
        });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return Response.json({
          candidates: [{ content: { parts: [{ text: "Gemini" }] } }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 },
        });
      }
      if (url.includes("api.anthropic.com")) {
        return Response.json({
          content: [{ type: "text", text: "Claude" }],
          usage: { input_tokens: 100, output_tokens: 50, server_tool_use: { web_search_requests: 1 } },
        });
      }
      throw new Error(`unexpected URL: ${url}`);
    }, async () => {
      const summary = await executeVitrineQuery(admin, {
        id: "query-1",
        user_id: "user-1",
        pergunta: "Onde comprar um tênis?",
        pais: "BR",
        idioma: "pt-BR",
        regiao: null,
        frequencia: "semanal",
      });
      assertEquals(summary.length, 3);
    });
  });

  assertEquals(runs.length, 3);
  assertEquals(runs.find((run) => run.engine === "chatgpt").model_version, "gpt-6-luna");
  assertEquals(runs.find((run) => run.engine === "google_ai").model_version, null);
  assertEquals(runs.find((run) => run.engine === "claude").model_version, null);
});
