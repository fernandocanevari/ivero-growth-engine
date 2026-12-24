import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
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
    site: { site_key: "uniodonto", origin: "https://www.uniodontocop.com.br", status: "ok", rule: "home_only", rule_version: "home-first-v1", cached: false, read_at: "2026-12-22T12:00:00Z", home_words: 320, total_words: 320, credits_estimated: 1, content_hash: "abc123test", pages: [{ url: "https://www.uniodontocop.com.br", kind: "home", words: 320, markdown: "Texto lido de teste" }] },
    results, skipped_cap: [],
    total_cost_usd: results.reduce((sum, row) => sum + row.cost_usd, 0), daily_cost_usd: 0.002,
  };
}

async function confirm() {
  fireEvent.click(await screen.findByRole("button", { name: "Rodar teste (até US$ 0,10 + até 6 créditos do Firecrawl)" }));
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
    expect(await screen.findByRole("heading", { name: "Teste do Diagnóstico com o site" })).toBeInTheDocument();
    expect(screen.getByText("Nenhum teste rodado nesta tela ainda.")).toBeInTheDocument();
    expect(state.invoke).not.toHaveBeenCalled();
  });

  it("gives a non-admin the existing restricted-access behavior and makes no call", () => {
    open();
    expect(screen.getByText("Acesso restrito a administradores.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rodar teste (até US$ 0,10 + até 6 créditos do Firecrawl)" })).not.toBeInTheDocument();
    expect(state.invoke).not.toHaveBeenCalled();
  });

  it("gates the function call behind the cost confirmation dialog", async () => {
    state.admin = true;
    state.invoke.mockResolvedValue({ data: outcome(), error: null });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Rodar teste (até US$ 0,10 + até 6 créditos do Firecrawl)" }));
    expect(screen.getByText("Este teste faz até 12 chamadas reais à OpenAI, com limite de US$ 0,10 para o dia, incluindo testes feitos antes hoje, e até 6 leituras reais de páginas no Firecrawl (cerca de 6 créditos). Nada é salvo para nenhum cliente.")).toBeInTheDocument();
    expect(state.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e rodar" }));
    expect(await screen.findByText(/Custo total dos dois sites: US\$ 0,00400/)).toBeInTheDocument();
    expect(state.invoke).toHaveBeenCalledTimes(2);
    expect(state.invoke).toHaveBeenCalledWith("diagnostic-model-test", {
      body: { siteKey: "uniodonto", runs: 3 },
    });
  });

  it("renders per-run answers, expandable raw text, and per-model score spread", async () => {
    state.admin = true;
    state.invoke.mockResolvedValue({ data: outcome(), error: null });
    open();
    await confirm();
    const site = within(await screen.findByTestId("site-uniodonto"));
    expect(await site.findByTestId("spread-gpt-4o-mini-overall")).toHaveTextContent("10");
    expect(site.getByTestId("spread-gpt-4o-mini-clareza")).toHaveTextContent("20");
    expect(site.getByText("Variação (máximo − mínimo)")).toBeInTheDocument();
    fireEvent.click(site.getAllByRole("button", { name: "Ver texto" })[0]);
    expect(site.getByText("texto-gpt-4o-mini-1")).toBeInTheDocument();
  });

  it("states plainly when the daily cap prevented remaining calls", async () => {
    state.admin = true;
    const skipped = { ...result("gpt-6-luna", 2, 0, 0), status: "skipped_cap" as const, raw_content: "", overall_score: null };
    state.invoke.mockResolvedValue({ data: { ...outcome([skipped]), skipped_cap: [{ model: "gpt-6-luna", run_index: 2 }] }, error: null });
    open();
    await confirm();
    expect(await screen.findByText("O limite diário de US$ 0,10 foi alcançado. As chamadas restantes não foram feitas.")).toBeInTheDocument();
    expect(within(screen.getByTestId("site-uniodonto")).getByText("Não feita (limite)")).toBeInTheDocument();
  });

  it("shows a friendly error state when the function fails", async () => {
    state.admin = true;
    state.invoke.mockResolvedValue({ data: null, error: new Error("failed") });
    open();
    await confirm();
    expect(await within(await screen.findByTestId("site-uniodonto")).findByRole("alert")).toHaveTextContent("Não foi possível concluir o teste deste site. Tente novamente em alguns minutos.");
  });
  it("shows the ok reading card and its text toggle", async () => {
    state.admin = true; state.invoke.mockResolvedValue({data:outcome(),error:null}); open(); await confirm();
    const site = within(await screen.findByTestId("site-uniodonto"));
    expect(await site.findByText("Leitura do site")).toBeInTheDocument();
    expect(site.getByText(/Lido · home só/)).toBeInTheDocument();
    expect(site.getByText(/Home: 320 palavras/)).toBeInTheDocument();
    expect(site.getByText(/leitura nova/)).toBeInTheDocument();
    fireEvent.click(site.getByText("Ver texto lido"));
    expect(site.getByText("Texto lido de teste")).toBeVisible();
  });

  it("shows no score for each not-ok reading status", async () => {
    state.admin = true;
    state.invoke.mockResolvedValue({data:{...outcome([]),site:{...outcome().site,status:"busy"}},error:null});
    open();await confirm();
    const site = within(await screen.findByTestId("site-uniodonto"));
    expect(await site.findByText(/Nenhum score foi feito: ocupado/)).toBeInTheDocument();
    expect(site.queryByText("Respostas por modelo e rodada")).not.toBeInTheDocument();
  });

  it("runs Uniodonto then Sadia sequentially and survives failure on the first", async () => {
    state.admin = true;
    let finishFirst: (value: unknown) => void = () => {};
    state.invoke.mockImplementationOnce(() => new Promise((resolve) => { finishFirst=resolve; }))
      .mockResolvedValueOnce({data:{...outcome(),site:{...outcome().site,site_key:"sadia",origin:"https://www.sadia.com.br"}},error:null});
    open();await confirm();
    await waitFor(()=>expect(state.invoke).toHaveBeenCalledTimes(1));
    expect(state.invoke.mock.calls[0][1].body.siteKey).toBe("uniodonto");
    expect(screen.getByText(/Lendo o site da Uniodonto/)).toBeInTheDocument();
    finishFirst({data:null,error:new Error("mock failure")});
    const sadia = within(await screen.findByTestId("site-sadia"));
    expect(await sadia.findByText("Leitura do site")).toBeInTheDocument();
    expect(state.invoke.mock.calls[1][1].body.siteKey).toBe("sadia");
    expect(within(screen.getByTestId("site-uniodonto")).getByRole("alert")).toBeInTheDocument();
  });

});
