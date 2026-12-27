import type { VitrineEngine } from './vitrine-engines.ts';
export const COLLECTION_CALL_TIMEOUT_MS = 75_000;
export const COLLECTION_CHUNK_LEASE_SECONDS = 180;
export const COLLECTION_RETRY_MARGIN = 1.25;
export const COLLECTION_STALE_MS = 45 * 60_000;
export const COLLECTION_WORST_CASE_USD: Record<VitrineEngine, number> = {
  chatgpt: 0.03, google_ai: 0.05, claude: 0.10,
};
export function estimateCollectionCost(engines: VitrineEngine[], questions: number, repetitions: number): number {
  return Number((engines.reduce((sum, engine) => sum + COLLECTION_WORST_CASE_USD[engine], 0)
    * questions * repetitions * COLLECTION_RETRY_MARGIN).toFixed(8));
}

// P191-b: interpretation batch bounds do not change measurement constants above.
export const COLLECTION_INTERPRETATION_BATCH_SIZE = 20; // At most twenty leased answers per invocation.
export const COLLECTION_INTERPRETATION_CONCURRENCY = 3; // Three simultaneous provider requests.
export const COLLECTION_INTERPRETATION_TIMEOUT_MS = 60_000; // Maximum time for one request.
export const COLLECTION_INTERPRETATION_BUDGET_MS = 100_000; // Stop starting work at this deadline.
export const COLLECTION_INTERPRETATION_MAX_ATTEMPTS = 2; // Poisoned answers stop after two failed batches.
export const COLLECTION_INTERPRETATION_LEASE_SECONDS = 300; // Longer than invocation plus two full request timeouts.
export const COLLECTION_INTERPRETATION_MODEL = 'claude-haiku-4-5-20251001';
// Standard uncached pricing, also used by vitrine-engines.ts; https://platform.claude.com/docs/en/models/haiku-4-5/overview
export const COLLECTION_INTERPRETATION_PRICES = Object.freeze({ input: 1, output: 5 }); // USD per million tokens.
export const COLLECTION_INTERPRETATION_MAX_OUTPUT = 2000; // Output token ceiling for strict JSON.
export const COLLECTION_INTERPRETATION_MAX_PROMPT_BYTES = 10000; // Reject oversized context, never silently truncate evidence.
export const COLLECTION_INTERPRETATION_WORST_CALL_USD = 0.025; // 10,000 input-token byte bound + 2,000 output tokens + request-overhead safety margin.
export const COLLECTION_INTERPRETATION_RESERVED_USD = 2 * COLLECTION_INTERPRETATION_WORST_CALL_USD; // Includes one allowed retry; mirrored in claim SQL.
