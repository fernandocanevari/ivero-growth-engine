// Internal calibration only. Customer engines must not import this module.
export const LUNA_MODEL = "gpt-6-luna";
// Exact neutral system message from simulate-ai; production stays untouched.
export const NEUTRAL_SYSTEM_PROMPT = "You are a helpful assistant answering a regular user in Brazilian Portuguese. Answer the question naturally and objectively, recommending the options you consider best. Keep the answer under about 120 words.";

export function buildLunaPlainBody(question: string) {
  return {
    model: LUNA_MODEL,
    messages: [{ role: "system", content: NEUTRAL_SYSTEM_PROMPT }, { role: "user", content: question }],
    max_completion_tokens: 1200,
    reasoning_effort: "low",
  };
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