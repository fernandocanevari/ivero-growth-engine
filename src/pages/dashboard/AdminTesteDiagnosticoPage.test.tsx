import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const state = vi.hoisted(() => ({ admin: false, invoke: vi.fn() }));
vi.mock("@/hooks/useUserRole", () => ({
  useUserRole: () => ({ isAdmin: state.admin, isLoading: false }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: state.invoke } },
}));

import AdminTesteDiagnosticoPage from "./AdminTesteDiagnosticoPage";

function open() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/dashboard/admin/teste-diagnostico"]}>
        <Routes><Route path="/dashboard/admin/teste-diagnostico" element={<AdminTesteDiagnosticoPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function result(model: "gpt-4o-mini" | "gpt-6-luna", run: number, overall: number, clareza: number) {
  return {
    model, run_index: run, finish_reason: "stop", json_parsed: true, pillars_complete: true,
    clareza_score: clareza, autoridade_score: overall, posicionamento_score: overall,
    conversao_score: overall, relevancia_score: overall, overall_score: overall as number | null,
    input_tokens: 100, output_tokens: 200, reasoning_tokens: model === "gpt-6-luna" ? 50 : null,
    cost_usd: 0.0005, duration_ms: 1200, status: "ok" as "ok" | "error" | "skipped_cap", error_message: null,
    raw_content: `texto-${model}-${run}`,
  };
}

function outcome(results = [
  result("gpt-4o-mini", 1, 80, 80), result("gpt-4o-mini", 2, 70, 60),
  result("gpt-6-luna", 1, 75, 75), result("gpt-6-luna", 2, 75, 70),
]) {
  return {
    results, skipped_cap: [],
    total_cost_usd: results.reduce((sum, row) => sum + row.cost_usd, 0), daily_cost_usd: 0.002,
  };
}

async function confirm() {
  fireEvent.click(await screen.findByRole("button", { name: "Rodar teste (até US$ 0,10)" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar e rodar" }));
}

describe("temporary admin diagnostic model test", () => {
  beforeEach(() => {
    state.admin = false;
    state.invoke.mockReset();
  });

  it("shows the harness and its empty state to an admin", async () => {
    state.admin = true;
    open();
    expect(await screen.findByRole("heading", { name: "Teste do Diagnóstico" })).toBeInTheDocument();
    expect(screen.getByText("Nenhum teste rodado nesta tela ainda.")).toBeInTheDocument();
    expect(state.invoke).not.toHaveBeenCalled();
  });

  it("gives a non-admin the existing restricted-access behavior and makes no call", () => {
    open();
    expect(screen.getByText("Acesso restrito a administradores.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rodar teste (até US$ 0,10)" })).not.toBeInTheDocument();
    expect(state.invoke).not.toHaveBeenCalled();
  });

  it("gates the function call behind the cost confirmation dialog", async () => {
    state.admin = true;
    state.invoke.mockResolvedValue({ data: outcome(), error: null });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Rodar teste (até US$ 0,10)" }));
    expect(screen.getByText("Este teste faz até 6 chamadas reais à OpenAI, com custo de até US$ 0,10. Nada é salvo para nenhum cliente.")).toBeInTheDocument();
    expect(state.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e rodar" }));
    expect(await screen.findByText("Custo total deste teste: US$ 0,00200")).toBeInTheDocument();
    expect(state.invoke).toHaveBeenCalledTimes(1);
    expect(state.invoke).toHaveBeenCalledWith("diagnostic-model-test", {
      body: { brandName: "Uniodonto Centro Oeste Paulista", runs: 3 },
    });
  });

  it("renders per-run answers, expandable raw text, and per-model score spread", async () => {
    state.admin = true;
    state.invoke.mockResolvedValue({ data: outcome(), error: null });
    open();
    await confirm();
    expect(await screen.findByTestId("spread-gpt-4o-mini-overall")).toHaveTextContent("10");
    expect(screen.getByTestId("spread-gpt-4o-mini-clareza")).toHaveTextContent("20");
    expect(screen.getByText("Variação (máximo − mínimo)")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Ver texto" })[0]);
    expect(screen.getByText("texto-gpt-4o-mini-1")).toBeInTheDocument();
  });

  it("states plainly when the daily cap prevented remaining calls", async () => {
    state.admin = true;
    const skipped = { ...result("gpt-6-luna", 2, 0, 0), status: "skipped_cap" as const, raw_content: "", overall_score: null };
    state.invoke.mockResolvedValue({ data: { ...outcome([skipped]), skipped_cap: [{ model: "gpt-6-luna", run_index: 2 }] }, error: null });
    open();
    await confirm();
    expect(await screen.findByText("O limite diário de US$ 0,10 foi alcançado. As chamadas restantes não foram feitas.")).toBeInTheDocument();
    expect(screen.getByText("Não feita (limite)")).toBeInTheDocument();
  });

  it("shows a friendly error state when the function fails", async () => {
    state.admin = true;
    state.invoke.mockResolvedValue({ data: null, error: new Error("failed") });
    open();
    await confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível concluir o teste. Tente novamente em alguns minutos.");
  });
});
