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
