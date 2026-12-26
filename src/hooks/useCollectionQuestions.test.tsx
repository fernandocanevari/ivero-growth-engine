import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
import { useCollectionQuestions, collectionQuestionsKey } from "./useCollectionQuestions";
import type { QuestionsStatus } from "@/lib/collection-questions-client";
const base = { ok: true, questions: [], plan_allowed: true, can_change: true, latest_reading: null } as QuestionsStatus;
let client: QueryClient;
let visible = "visible";
const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(1); }); };
beforeEach(() => {
  vi.useFakeTimers(); invoke.mockReset(); visible = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visible });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); vi.useRealTimers(); });
function mount(progress: string | null, onPage = true, brand = "a") {
  const data = { ...base, latest_reading: progress ? { status: progress } : null } as QuestionsStatus;
  client.setQueryData(collectionQuestionsKey(brand), data);
  invoke.mockResolvedValue({ data, error: null });
  return renderHook(() => useCollectionQuestions(brand, onPage), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}
it.each(["reserved", "running"])("polls every 30 seconds only for visible %s", async progress => {
  mount(progress); await flush(); expect(invoke).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(29_998); }); expect(invoke).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(2); }); expect(invoke).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); }); expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke.mock.calls.every(c => c[1].body.action === "status")).toBe(true);
});
it.each([null, "completed", "partial", "failed"])("does not poll %s", async progress => { mount(progress); await act(async () => { await vi.advanceTimersByTimeAsync(90_000); }); expect(invoke).not.toHaveBeenCalled(); });
it("pauses hidden tabs and refetches once on visible return while active", async () => {
  mount("running"); visible = "hidden"; act(() => document.dispatchEvent(new Event("visibilitychange")));
  await act(async () => { await vi.advanceTimersByTimeAsync(90_000); }); expect(invoke).not.toHaveBeenCalled();
  visible = "visible"; act(() => document.dispatchEvent(new Event("visibilitychange"))); await flush(); expect(invoke).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); }); expect(invoke).toHaveBeenCalledTimes(2);
});
it("overview never polls or refetches on visible return", async () => { mount("running", false); visible = "hidden"; act(() => document.dispatchEvent(new Event("visibilitychange"))); visible = "visible"; act(() => document.dispatchEvent(new Event("visibilitychange"))); await act(async () => { await vi.advanceTimersByTimeAsync(90_000); }); expect(invoke).not.toHaveBeenCalled(); });
it("finished status ends polling", async () => { mount("running"); act(() => client.setQueryData(collectionQuestionsKey("a"), base)); await act(async () => { await vi.advanceTimersByTimeAsync(90_000); }); expect(invoke).not.toHaveBeenCalled(); });
it("unmount stops page polling", async () => { const h = mount("reserved"); h.unmount(); await act(async () => { await vi.advanceTimersByTimeAsync(90_000); }); expect(invoke).not.toHaveBeenCalled(); });
it("query keys isolate active brands", () => { expect(collectionQuestionsKey("a")).not.toEqual(collectionQuestionsKey("b")); });
it("missing brand never requests status", async () => { renderHook(() => useCollectionQuestions(undefined), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> }); await flush(); expect(invoke).not.toHaveBeenCalled(); });
