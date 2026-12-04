import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));

import { useAutoBrandLogo, __resetAutoBrandLogoForTests, type AutoLogoBrand } from "./useAutoBrandLogo";

function Probe({ brands }: { brands: AutoLogoBrand[] }) {
  useAutoBrandLogo(brands);
  return null;
}
let qc: QueryClient;
const mount = (brands: AutoLogoBrand[]) => render(<QueryClientProvider client={qc}><Probe brands={brands} /></QueryClientProvider>);
const flush = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

beforeEach(() => {
  __resetAutoBrandLogoForTests();
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { ok: true, status: "not_found", generic: false }, error: null });
  qc = new QueryClient();
});

describe("useAutoBrandLogo", () => {
  it("marca elegível: uma chamada; re-render e segunda montagem não repetem", async () => {
    const b = [{ id: "a", logo_url: "", website: "x.com" }];
    const r = mount(b);
    r.rerender(<QueryClientProvider client={qc}><Probe brands={[...b]} /></QueryClientProvider>);
    mount(b);
    await flush();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("fetch-brand-logo", { body: { brand_id: "a" } });
  });
  it("não elegíveis: nenhuma chamada", async () => {
    mount([
      { id: "u", website: "x.com" },
      { id: "n", logo_url: "https://x/l.png", website: "x.com" },
      { id: "b", logo_url: "", website: "  ", onboarding_completed_at: null },
    ]);
    await flush();
    expect(invoke).not.toHaveBeenCalled();
  });
  it("site vazio mas onboarding concluído: uma chamada", async () => {
    mount([{ id: "o", logo_url: "", website: "", onboarding_completed_at: "2026-11-01" }]);
    await flush();
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("5 marcas: nunca mais de 2 em andamento", async () => {
    let cur = 0, max = 0;
    const resolvers: (() => void)[] = [];
    invoke.mockImplementation(() => { cur++; max = Math.max(max, cur); return new Promise((res) => resolvers.push(() => { cur--; res({ data: { status: "not_found" } }); })); });
    mount(["1", "2", "3", "4", "5"].map((id) => ({ id, logo_url: "", website: "x.com" })));
    await flush();
    while (resolvers.length) { resolvers.shift()!(); await flush(); }
    expect(invoke).toHaveBeenCalledTimes(5);
    expect(max).toBe(2);
  });
  it("erro ou rejeição: sem exceção e sem nova tentativa", async () => {
    invoke.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ data: null, error: new Error("y") });
    mount([{ id: "e1", logo_url: "", website: "x.com" }, { id: "e2", logo_url: "", website: "x.com" }]);
    await flush();
    mount([{ id: "e1", logo_url: "", website: "x.com" }, { id: "e2", logo_url: "", website: "x.com" }]);
    await flush();
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it("resposta saved: invalida as duas consultas uma vez", async () => {
    const spy = vi.spyOn(qc, "invalidateQueries");
    invoke.mockResolvedValueOnce({ data: { status: "saved" } }).mockResolvedValueOnce({ data: { status: "not_found" } });
    mount([{ id: "s1", logo_url: "", website: "x.com" }, { id: "s2", logo_url: "", website: "x.com" }]);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy).toHaveBeenCalledWith({ queryKey: ["agency-brands"] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["brand_settings"] });
  });
  it("só not_found sem genérico: nenhuma invalidação", async () => {
    const spy = vi.spyOn(qc, "invalidateQueries");
    mount([{ id: "nf", logo_url: "", website: "x.com" }]);
    await flush();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
  });
});
