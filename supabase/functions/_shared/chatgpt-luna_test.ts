import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildLunaPlainBody, buildLunaSearchBody, NEUTRAL_SYSTEM_PROMPT } from "./chatgpt-luna.ts";
import { buildPrompt } from "./vitrine-engines.ts";

Deno.test("plain Luna uses completion limit and omits unsupported legacy parameters", () => {
  assertEquals(buildLunaPlainBody("Qual é a capital do Brasil?"), {
    model: "gpt-6-luna", messages: [{ role: "system", content: NEUTRAL_SYSTEM_PROMPT }, { role: "user", content: "Qual é a capital do Brasil?" }],
    max_completion_tokens: 1200, reasoning_effort: "low",
  });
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