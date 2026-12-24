export const ALL_ENGINE_IDS = ["ChatGPT", "Gemini", "Google Modo IA", "Claude"] as const;
export const ANONYMOUS_ENGINE_IDS = ["ChatGPT", "Gemini", "Google Modo IA"] as const;

// Rough per-answer estimates only; replace them with real provider billing data.
export const ESTIMATED_COST_USD: Record<string, number> = {
  ChatGPT: 0.0004,
  Gemini: 0.0003,
  "Google Modo IA": 0.035,
  Claude: 0.003,
};

export interface TokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface EngineResultLike {
  model: string;
  error?: boolean;
  errorMessage?: string;
}

export interface QuotaBlock {
  allowed: false;
  error: "quota_exceeded";
  needed: number;
  remaining: number;
  limit: number;
  resets_at: string;
}

export function intersectEngines(configured: readonly string[], allowed: readonly string[]): string[] {
  const allowedSet = new Set(allowed);
  return configured.filter((engine) => allowedSet.has(engine));
}

export function diagnosticEngines(
  configured: readonly string[],
  logged: boolean,
  requested?: unknown,
): string[] {
  const diagnosticConfigured = configured.filter((engine) => engine !== "Google Modo IA");
  if (!logged) return intersectEngines(diagnosticConfigured, ANONYMOUS_ENGINE_IDS);
  if (!Array.isArray(requested)) return [...diagnosticConfigured];
  return intersectEngines(diagnosticConfigured, requested.filter((value): value is string => typeof value === "string"));
}

export function simulatorEngines(
  configured: readonly string[],
  allowed: readonly string[],
  admin = false,
): string[] {
  return admin ? [...configured] : intersectEngines(configured, allowed);
}

export function checkSimulationQuota(
  limit: number,
  used: number,
  needed: number,
  resetsAt: string,
): { allowed: true; remaining: number } | QuotaBlock {
  const remaining = Math.max(limit - used, 0);
  if (remaining >= needed) return { allowed: true, remaining: remaining - needed };
  return { allowed: false, error: "quota_exceeded", needed, remaining, limit, resets_at: resetsAt };
}

export function chargeSimulationResults(results: readonly EngineResultLike[]): {
  charged: number;
  countedByEngine: Record<string, boolean>;
} {
  const countedByEngine = Object.fromEntries(results.map((result) => [result.model, result.error !== true]));
  return { charged: results.filter((result) => result.error !== true).length, countedByEngine };
}

export function estimatedCostUsd(engine: string, answered: boolean): number | null {
  return answered ? ESTIMATED_COST_USD[engine] ?? null : null;
}

export function extractTokenUsage(engine: string, data: any): TokenUsage {
  if (engine === "ChatGPT") {
    return {
      inputTokens: Number.isFinite(data?.usage?.prompt_tokens) ? data.usage.prompt_tokens : null,
      outputTokens: Number.isFinite(data?.usage?.completion_tokens) ? data.usage.completion_tokens : null,
    };
  }
  if (engine === "Gemini" || engine === "Google Modo IA") {
    return {
      inputTokens: Number.isFinite(data?.usageMetadata?.promptTokenCount) ? data.usageMetadata.promptTokenCount : null,
      outputTokens: Number.isFinite(data?.usageMetadata?.candidatesTokenCount) ? data.usageMetadata.candidatesTokenCount : null,
    };
  }
  if (engine === "Claude") {
    return {
      inputTokens: Number.isFinite(data?.usage?.input_tokens) ? data.usage.input_tokens : null,
      outputTokens: Number.isFinite(data?.usage?.output_tokens) ? data.usage.output_tokens : null,
    };
  }
  return { inputTokens: null, outputTokens: null };
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function rolling30DayWindow(now: Date): { start: Date } {
  return { start: new Date(now.getTime() - THIRTY_DAYS_MS) };
}

export function isInRolling30DayWindow(createdAt: Date, now: Date): boolean {
  return createdAt > rolling30DayWindow(now).start;
}

/** Counted timestamps must already belong to the current rolling window. */
export function simulationFitsAgainAt(
  countedTimestamps: readonly string[],
  limit: number,
  used: number,
  needed: number,
): Date | null {
  const remaining = Math.max(limit - used, 0);
  if (remaining >= needed) return null;
  const shortfall = needed - remaining;
  const sorted = countedTimestamps
    .map((value) => new Date(value).getTime())
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const fit = sorted[shortfall - 1];
  return fit === undefined ? null : new Date(fit + THIRTY_DAYS_MS);
}
