import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCompetitorActions, type CompetitorActionResult } from "./useCompetitorActions";
import type { Competitor } from "./useCompetitors";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
const competitor = (nome = "Itaú", approved = true): Competitor => ({ id: "saved", brand_id: "brand", nome, url: "https://example.com", sugerido_por_ia: true, aprovado_pelo_usuario: approved, created_at: "2026-12-01T12:00:00Z" });
type Call = { operation: string; payload?: unknown; filters: [string, unknown][]; selected?: string };
let rows: Competitor[], calls: Call[], failure: string | null, client: QueryClient;
const error = new Error("mocked failure");
beforeEach(() => {
  rows = []; calls = []; failure = null;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  from.mockReset();
  from.mockImplementation((table: string) => {
    expect(table).toBe("competitors");
    const call: Call = { operation: "read", filters: [] };
    const response = () => {
      calls.push(call);
      return { data: call.operation === "insert" ? { id: "new" } : rows, error: failure === call.operation ? error : null };
    };
    const chain = {
      select: (selected: string) => { call.selected = selected; return chain; },
      eq: (key: string, value: unknown) => { call.filters.push([key, value]); return chain; },
      in: (key: string, value: unknown[]) => { call.filters.push([key, value]); return chain; },
      insert: (payload: unknown) => { call.operation = "insert"; call.payload = payload; return chain; },
      update: (payload: unknown) => { call.operation = "update"; call.payload = payload; return chain; },
      delete: () => { call.operation = "delete"; return chain; },
      single: () => Promise.resolve(response()),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(response()).then(resolve),
    };
    return chain;
  });
});
afterEach(() => { cleanup(); client.clear(); });
function mount() {
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const hook = renderHook(() => useCompetitorActions("brand"), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  return { ...hook, invalidate };
}
const writes = () => calls.filter(call => call.operation !== "read");
describe("P211 useCompetitorActions", () => {
  it("reads all brand rows, inserts exactly one approved row and refreshes only its query", async () => {
    const { result, invalidate } = mount();
    let response: CompetitorActionResult;
    await act(async () => { response = await result.current.add("Cresol", 10); });
    expect(response!).toEqual({ kind: "added", id: "new" });
    expect(calls[0]).toEqual({ operation: "read", filters: [["brand_id", "brand"]], selected: "id, nome, url, sugerido_por_ia, aprovado_pelo_usuario, created_at" });
    expect(writes()).toEqual([{ operation: "insert", filters: [], selected: "id", payload: { brand_id: "brand", nome: "Cresol", sugerido_por_ia: false, aprovado_pelo_usuario: true } }]);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ["competitors", "brand"] });
    expect(result.current.pending).toBe(false);
  });
  it("returns exists without writing for an approved accent-insensitive match, even at limit", async () => {
    rows = [competitor()];
    const { result, invalidate } = mount();
    await act(async () => { expect(await result.current.add("itau", 1)).toEqual({ kind: "exists" }); });
    expect(writes()).toEqual([]);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ["competitors", "brand"] });
  });
  it("reactivates an unapproved normalized match by its id, without inserting", async () => {
    rows = [competitor("Itaú", false)];
    const { result, invalidate } = mount();
    await act(async () => { expect(await result.current.add("ITAU", 1)).toEqual({ kind: "reactivated", id: "saved" }); });
    expect(writes()).toEqual([{ operation: "update", filters: [["id", "saved"]], payload: { aprovado_pelo_usuario: true } }]);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ["competitors", "brand"] });
  });
  it.each([1, 2])("blocks stale additions when approved count %i meets or exceeds the limit", async count => {
    rows = Array.from({ length: count }, (_, i) => ({ ...competitor(`Other ${i}`), id: `c${i}` })).concat(competitor("Cresol", false));
    const { result, invalidate } = mount();
    await act(async () => { expect(await result.current.add("Cresol", 1)).toEqual({ kind: "limit" }); });
    expect(writes()).toEqual([]); expect(invalidate).not.toHaveBeenCalled();
  });
  it("unlimited additions ignore the approved count", async () => {
    rows = Array.from({ length: 20 }, (_, i) => competitor(`Other ${i}`));
    const { result } = mount();
    await act(async () => { expect(await result.current.add("Cresol", null)).toEqual({ kind: "added", id: "new" }); });
    expect(writes()).toHaveLength(1);
  });
  it("deletes only the supplied id and returns the full row for restoration", async () => {
    const row = competitor();
    const { result, invalidate } = mount();
    await act(async () => { expect(await result.current.remove(row)).toEqual({ kind: "removed", row }); });
    expect(calls).toEqual([{ operation: "delete", filters: [["id", row.id]] }]);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ["competitors", "brand"] });
  });
  it("removes by id then adds the same company as a new row without reusing the old id", async () => {
    const row = competitor();
    rows = [row];
    const { result, invalidate } = mount();
    await act(async () => { await result.current.remove(row); });
    rows = [];
    await act(async () => { expect(await result.current.add(row.nome, 10)).toEqual({ kind: "added", id: "new" }); });
    expect(writes()).toEqual([
      { operation: "delete", filters: [["id", "saved"]] },
      { operation: "insert", filters: [], selected: "id", payload: { brand_id: "brand", nome: row.nome, sugerido_por_ia: false, aprovado_pelo_usuario: true } },
    ]);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(writes()[1].payload).not.toHaveProperty("id");
    expect(writes()[1].payload).not.toHaveProperty("created_at");
  });
  it("keeps pending true until the invalidation has completed", async () => {
    const { result, invalidate } = mount();
    let finish!: () => void;
    invalidate.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    let operation!: Promise<CompetitorActionResult>;
    act(() => { operation = result.current.add("Cresol", 10); });
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
    expect(result.current.pending).toBe(true);
    await act(async () => { finish(); await operation; });
    expect(result.current.pending).toBe(false);
  });
  it.each(["read", "insert", "update", "delete"])("rethrows %s errors without invalidation or a second write", async operation => {
    failure = operation;
    if (operation === "update") rows = [competitor("Cresol", false)];
    const { result, invalidate } = mount();
    await act(async () => {
      const promise = operation === "delete" ? result.current.remove(competitor())
        : result.current.add("Cresol", 10);
      await expect(promise).rejects.toBe(error);
    });
    expect(invalidate).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(operation === "read" ? 0 : 1);
    expect(result.current.pending).toBe(false);
  });
});

describe("P214 useCompetitorActions.apply", () => {
  it("deletes duplicate approved matches, reactivates an unapproved match and inserts one array in order", async () => {
    rows = [
      { ...competitor("Itaú"), id: "a" },
      { ...competitor("ITAÚ"), id: "b" },
      { ...competitor("Sicoob"), id: "c" },
      { ...competitor("Cresol", false), id: "d" },
    ];
    const { result, invalidate } = mount();
    let response: Awaited<ReturnType<typeof result.current.apply>>;
    await act(async () => { response = await result.current.apply({ add: ["Cresol", "Nubank", "cresol"], remove: ["itau"] }, 10); });
    expect(response!).toEqual({ kind: "applied", added: ["Cresol", "Nubank"], removed: ["Itaú"], finalCount: 3 });
    expect(writes()).toEqual([
      { operation: "delete", filters: [["id", ["a", "b"]]] },
      { operation: "update", filters: [["id", ["d"]]], payload: { aprovado_pelo_usuario: true } },
      { operation: "insert", filters: [], payload: [{ brand_id: "brand", nome: "Nubank", sugerido_por_ia: false, aprovado_pelo_usuario: true }] },
    ]);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ["competitors", "brand"] });
    expect(result.current.pending).toBe(false);
  });
  it("skips empty statements and does not insert an already approved normalized name", async () => {
    rows = [competitor("Itaú")];
    const { result, invalidate } = mount();
    await act(async () => { expect(await result.current.apply({ add: ["itau"], remove: [] }, 10)).toEqual({ kind: "applied", added: [], removed: [], finalCount: 1 }); });
    expect(writes()).toEqual([]);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ["competitors", "brand"] });
  });
  it("returns limit with zero writes when the fresh final count exceeds the plan", async () => {
    rows = [{ ...competitor("A"), id: "a" }, { ...competitor("B"), id: "b" }];
    const { result, invalidate } = mount();
    await act(async () => { expect(await result.current.apply({ add: ["Cresol"], remove: [] }, 2)).toEqual({ kind: "limit" }); });
    expect(writes()).toEqual([]); expect(invalidate).not.toHaveBeenCalled();
  });
  it("rethrows a write error, invalidates once and leaves pending false", async () => {
    failure = "insert";
    const { result, invalidate } = mount();
    await act(async () => { await expect(result.current.apply({ add: ["Cresol"], remove: [] }, 10)).rejects.toBe(error); });
    expect(writes()).toHaveLength(1);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ["competitors", "brand"] });
    expect(result.current.pending).toBe(false);
  });
});
