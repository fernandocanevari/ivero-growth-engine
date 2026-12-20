import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
const state = vi.hoisted(() => ({ admin: false, rows: [] as any[], reads: vi.fn() }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: state.admin, isLoading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
  state.reads(table);
  const query: any = { select: () => query, order: () => query, range: () => Promise.resolve({ data: state.rows, error: null }) };
  return query;
} } }));
import AdminCalibracaoPage, { summarizeCalibration } from "./AdminCalibracaoPage";
function open() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/dashboard/admin/calibracao"]}><Routes><Route path="/dashboard/admin/calibracao" element={<AdminCalibracaoPage />} /></Routes></MemoryRouter></QueryClientProvider>);
}
describe("admin-only calibration route", () => {
  beforeEach(() => { state.admin = false; state.rows = []; state.reads.mockClear(); });
  it("refuses non-admins without reading private calibration rows", () => {
    open();
    expect(screen.getByText("Acesso restrito a administradores.")).toBeInTheDocument();
    expect(state.reads).not.toHaveBeenCalled();
  });
  it("allows admins and reads only calibration data", async () => {
    state.admin = true; open();
    expect(await screen.findByRole("heading", { name: /^Comparação ChatGPT$/ })).toBeInTheDocument();
    expect(state.reads).toHaveBeenCalledWith("model_calibration_runs");
  });
  it("aggregates successful mention rate, known positions, all call costs and errors", () => {
    const base = { id: "a", run_date: "2026-12-20", model: "gpt-6-luna", path: "plain", brand_mentioned: true, mention_position: 2, answer_text: "answer", cost_usd: 0.01, duration_ms: 1000, status: "ok", error: null };
    const result = summarizeCalibration([base, { ...base, id: "b", brand_mentioned: false, mention_position: null, cost_usd: 0.03, duration_ms: 3000 }, { ...base, id: "c", status: "error", cost_usd: 0, duration_ms: 2000 }]);
    expect(result[0]).toMatchObject({ count: 3, rate: 0.5, position: 2, errors: 1, duration: 2000 });
    expect(result[0].cost).toBeCloseTo(0.04 / 3);
  });
});