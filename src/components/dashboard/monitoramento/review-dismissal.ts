import { useSyncExternalStore } from "react";
const fallback = new Map<string, number>();
const listeners = new Set<() => void>();
export const reviewDismissalKey = (brandId: string) => `ivero:questions-review:${brandId}`;
export function reviewHiddenUntil(brandId: string): number {
  try { return Math.max(Number(localStorage.getItem(reviewDismissalKey(brandId))) || 0, fallback.get(brandId) ?? 0); }
  catch { return fallback.get(brandId) ?? 0; }
}
export function dismissQuestionReview(brandId: string, now = Date.now()) {
  const until = now + 7 * 86400000;
  try { localStorage.setItem(reviewDismissalKey(brandId), String(until)); }
  catch { fallback.set(brandId, until); }
  listeners.forEach(listener => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
};
export function useQuestionReviewDismissal(brandId: string) {
  const until = useSyncExternalStore(subscribe, () => reviewHiddenUntil(brandId), () => 0);
  return { hidden: until > Date.now(), dismiss: () => dismissQuestionReview(brandId) };
}
