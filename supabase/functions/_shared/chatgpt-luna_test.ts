import { assertEquals, assertAlmostEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildLunaPlainBody, buildLunaSearchBody, NEUTRAL_SYSTEM_PROMPT, calculateLunaCost, extractUsage } from "./chatgpt-luna.ts";
import { buildPrompt } from "./vitrine-engines.ts";
import { run } from "../simulate-ai/neutral_prompt_test.ts";

Deno.test("plain Luna uses completion limit and omits unsupported legacy parameters", () => {
  assertEquals(buildLunaPlainBody("Qual é a capital do Brasil?"), {
    model: "gpt-6-luna", messages: [{ role: "system", content: NEUTRAL_SYSTEM_PROMPT }, { role: "user", content: "Qual é a capital do Brasil?" }],
    max_completion_tokens: 1200, reasoning_effort: "low",
  });
});

Deno.test("real plain verification usage costs 0.0000103 dollars", () => {
  assertAlmostEquals(calculateLunaCost(extractUsage("plain", { usage: { prompt_tokens: 53, completion_tokens: 10, completion_tokens_details: { reasoning_tokens: 0 } } })), 0.0000103, 1e-14);
});

Deno.test("reasoning output is not charged twice; web calls and separate search content are included", () => {
  const usage = extractUsage("search", { usage: { input_tokens: 18940, output_tokens: 1046, output_tokens_details: { reasoning_tokens: 280 }, search_content_tokens: 1000 }, output: [{ type: "web_search_call" }, { type: "web_search_call" }] });
  assertEquals(usage.reasoning_tokens, 280);
  assertAlmostEquals(calculateLunaCost(usage), 0.022517, 1e-14);
});

Deno.test("P187 production simulator uses Luna and no longer sends the legacy calibration body", async () => {
  const source = await Deno.readTextFile(new URL("../simulate-ai/index.ts", import.meta.url));
  const question = "Quais lojas você recomenda para comprar ferramentas?";
  const result = await run(source, "simulator", "", "Uma resposta neutra", false, { admin: true, engines: ["ChatGPT"] });
  const bodies = result.requests.map((body: string) => JSON.parse(body));
  assertEquals(bodies.find((body: any) => body.model === "gpt-4o-mini"), undefined);
  assertEquals(bodies.find((body: any) => body.model === "gpt-6-luna"), buildLunaPlainBody(question));
});

Deno.test("search Luna reuses neutral Vitrine prompt without brand or geography injection", () => {
  const ctx = { pergunta: "Onde comprar um lápis?", pais: "BR", idioma: "pt-BR", marcaNome: "Vonder", marcaDominio: "vonder.com.br" };
  const prompt = buildPrompt(ctx, "chatgpt");
  assertEquals(prompt.includes("Vonder"), false);
  assertEquals(prompt.includes("vonder.com.br"), false);
  assertEquals(buildLunaSearchBody(prompt, "BR", "São Paulo"), {
    model: "gpt-6-luna", input: prompt,
    tools: [{ type: "web_search", user_location: { type: "approximate", country: "BR", city: "São Paulo" } }],
    max_output_tokens: 2500, reasoning: { effort: "low" },
  });
});