import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
const state = vi.hoisted(() => ({ admin: false, rows: [] as any[], reads: vi.fn(), invoke: vi.fn() }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: state.admin, isLoading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  functions: { invoke: state.invoke },
  from: (table: string) => {
    state.reads(table);
    const data = table === "model_calibration_questions" ? [{ id: "q1", category: "Casa", position: 1, question_text: "Pergunta" }] : state.rows;
    const query: any = { select: () => query, eq: () => query, order: () => query, range: () => Promise.resolve({ data, error: null }), then: (cb: any) => Promise.resolve({ data, error: null }).then(cb) };
    return query;
  },
} }));
import AdminCalibracaoPage from "./AdminCalibracaoPage";
function open() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/dashboard/admin/calibracao"]}><Routes><Route path="/dashboard/admin/calibracao" element={<AdminCalibracaoPage />} /></Routes></MemoryRouter></QueryClientProvider>);
}
describe("admin-only calibration route", () => {
  beforeEach(() => { state.admin = false; state.rows = []; state.reads.mockClear(); state.invoke.mockReset(); });
  it("refuses non-admins without reading private calibration rows or calling the function", () => {
    open();
    expect(screen.getByText("Acesso restrito a administradores.")).toBeInTheDocument();
    expect(state.reads).not.toHaveBeenCalled();
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("allows admins and reads only calibration data", async () => {
    state.admin = true; open();
    expect(await screen.findByRole("heading", { name: /^Comparação ChatGPT$/ })).toBeInTheDocument();
    expect(new Set(state.reads.mock.calls.map((c) => c[0]))).toEqual(new Set(["model_calibration_runs", "model_calibration_questions"]));
    expect(screen.getByText("Disponível a partir de 2 dias de dados.")).toBeInTheDocument();
  });
  it("asks for confirmation before one paid round and reports what is left", async () => {
    state.admin = true;
    state.invoke.mockResolvedValue({ data: { enabled: true, done: 40, skipped: 0, remaining: 40 }, error: null });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Rodar agora" }));
    expect(screen.getByText("Esta rodada faz até 80 chamadas pagas à OpenAI (custo estimado de US$ 0,50 a US$ 1). Continuar?")).toBeInTheDocument();
    expect(state.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByText("Faltam 40 chamadas. Clique de novo para continuar.")).toBeInTheDocument();
    expect(state.invoke).toHaveBeenCalledTimes(1);
    expect(state.invoke).toHaveBeenCalledWith("model-calibration", { body: { action: "run" } });
  });
  it("cancelling the confirmation makes no call", async () => {
    state.admin = true; open();
    fireEvent.click(await screen.findByRole("button", { name: "Rodar agora" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(state.invoke).not.toHaveBeenCalled();
  });
});
