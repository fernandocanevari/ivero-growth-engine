// Internal calibration only. Customer engines must not import this module.
export const LUNA_MODEL = "gpt-6-luna";
// Exact neutral system message from simulate-ai; production stays untouched.
export const NEUTRAL_SYSTEM_PROMPT = "You are a helpful assistant answering a regular user in Brazilian Portuguese. Answer the question naturally and objectively, recommending the options you consider best. Keep the answer under about 120 words.";

export function buildLegacyPlainBody(question: string) {
  return { model: "gpt-4o-mini", messages: [{ role: "system", content: NEUTRAL_SYSTEM_PROMPT }, { role: "user", content: question }], max_tokens: 600, temperature: 0, seed: 42 };
}

export function buildLunaPlainBody(question: string) {
  return {
    model: LUNA_MODEL,
    messages: [{ role: "system", content: NEUTRAL_SYSTEM_PROMPT }, { role: "user", content: question }],
    max_completion_tokens: 1200,
    reasoning_effort: "low",
  };
}

export interface CalibrationUsage {
  input_tokens: number; output_tokens: number; reasoning_tokens: number | null;
  search_calls: number; search_content_tokens: number;
}

export function extractUsage(path: "plain" | "search", data: any): CalibrationUsage {
  const usage = data.usage ?? {};
  return {
    input_tokens: (path === "plain" ? usage.prompt_tokens : usage.input_tokens) ?? 0,
    output_tokens: (path === "plain" ? usage.completion_tokens : usage.output_tokens) ?? 0,
    reasoning_tokens: (path === "plain" ? usage.completion_tokens_details : usage.output_tokens_details)?.reasoning_tokens ?? null,
    search_calls: (data.output ?? []).filter((item: any) => item.type === "web_search_call").length,
    // The total input usage already includes search context. Only explicitly
    // reported separate billable search-content tokens are added here.
    search_content_tokens: usage.search_content_tokens ?? 0,
  };
}

export function calculateLunaCost(usage: CalibrationUsage): number {
  return (usage.input_tokens + usage.search_content_tokens) * 0.1 / 1e6
    + usage.output_tokens * 0.5 / 1e6 + usage.search_calls * 0.01;
}

export function buildLunaSearchBody(prompt: string, country = "BR", city?: string) {
  return {
    model: LUNA_MODEL,
    input: prompt,
    tools: [{ type: "web_search", user_location: { type: "approximate", country, ...(city ? { city } : {}) } }],
    max_output_tokens: 2500,
    reasoning: { effort: "low" },
  };
}