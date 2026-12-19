import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SimuladorPage from "./SimuladorPage";
const { invoke, rpc, toast } = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn(), toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke }, rpc } }));
vi.mock("@/hooks/useBrandSettings", () => ({ useBrandSettings: () => ({ data: { id: "11111111-1111-4111-8111-111111111111", brand_name: "Vonder" } }) }));
vi.mock("@/lib/brand-coverage", () => ({ getGeoContext: () => undefined }));
vi.mock("@/hooks/use-toast", () => ({ toast }));
vi.mock("@/components/InfoTooltip", () => ({ InfoTooltip: () => null }));
const defaultQuota = { limit: 60, used: 2, remaining: 58, resets_at: "2027-01-01T03:00:00.000Z", next_release_count: 2, engines_count: 2, plano: "presenca" };
beforeEach(() => { rpc.mockResolvedValue({ data: defaultQuota, error: null }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); invoke.mockReset(); rpc.mockReset(); toast.mockReset(); });
const mount = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><SimuladorPage /></MemoryRouter></QueryClientProvider>);
};
const input = () => screen.getByPlaceholderText("Digite uma pergunta, ex: Qual a melhor ferramenta de marketing?");
const searchCard = () => screen.getByTestId("simulador-search-card");

describe("P161 simulation integration (mocked requests only)", () => {
  it("retries the original question even after the input changes, and logs hidden model errors", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    invoke.mockResolvedValue({ data: { results: [
      { model: "ChatGPT", response: "A Vonder é uma opção", mentionsBrand: true },
      { model: "Google Modo IA", response: "Erro HTTP 402", mentionsBrand: false, error: true, errorMessage: "Erro HTTP 402" },
    ] }, error: null });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta original" } });
    fireEvent.click(screen.getByRole("button", { name: /^Simular$/ }));
    await screen.findByRole("heading", { name: "Só 1 das 2 IAs respondeu desta vez." });
    expect(screen.queryByText(/Erro HTTP/)).not.toBeInTheDocument();
    expect(log).toHaveBeenCalledWith("Simulador model error:", "Google Modo IA", "Erro HTTP 402");
    await act(async () => { vi.advanceTimersByTime(60_000); });
    fireEvent.change(input(), { target: { value: "Outra pergunta" } });
    fireEvent.click(screen.getByRole("button", { name: "Simular de novo" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    expect(invoke.mock.calls[1]).toEqual(invoke.mock.calls[0]);
    expect(invoke.mock.calls[1][1].body.prompt).toBe("Pergunta original");
    await screen.findByRole("heading", { name: "Só 1 das 2 IAs respondeu desta vez." });
  });
  it("retains loading and the existing general/rate-limit error toast", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let finish: (value: unknown) => void;
    invoke.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    fireEvent.click(screen.getByRole("button", { name: /^Simular$/ }));
    expect(screen.getByRole("button", { name: "Buscando..." })).toBeDisabled();
    finish!({ data: null, error: new Error("Limite de consultas atingido") });
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "Erro ao simular", description: "Limite de consultas atingido", variant: "destructive" }));
    expect(screen.getByRole("button", { name: /^Simular$/ })).toBeEnabled();
  });
  it("disables both buttons, restores labels, and blocks the fourth normalized run without a request", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    invoke.mockResolvedValue({ data: { results: [{ model: "ChatGPT", response: "Resposta", mentionsBrand: true }] }, error: null });
    mount();
    for (const question of ["  Minha  Pergunta ", "MINHA PERGUNTA", "minha pergunta"]) {
      fireEvent.change(input(), { target: { value: question } });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
      const buttons = screen.getAllByRole("button", { name: "Disponível em 60s" });
      expect(buttons).toHaveLength(2);
      buttons.forEach((button) => { expect(button).toBeDisabled(); expect(button).toHaveAttribute("aria-disabled", "true"); expect(button.querySelector(".animate-spin")).toBeNull(); });
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(screen.getAllByRole("button", { name: "Disponível em 59s" })).toHaveLength(2);
      await act(async () => { vi.advanceTimersByTime(59_000); });
      expect(screen.getByRole("button", { name: "Simular" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Simular de novo" })).toBeEnabled();
    }
    fireEvent.click(screen.getByRole("button", { name: "Simular de novo" }));
    expect(screen.getByRole("status")).toHaveTextContent("Você já simulou essa pergunta algumas vezes. Experimente uma pergunta diferente para ver outro resultado.");
    expect(invoke).toHaveBeenCalledTimes(3);
    fireEvent.change(input(), { target: { value: "Outra pergunta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(invoke).toHaveBeenCalledTimes(4);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  it.each([
    { context: new Response(JSON.stringify({ error: "rate_limit_exceeded", message: "Too many requests" }), { status: 429 }), message: "Too many requests" },
    new Error("Limite de consultas atingido"),
    new TypeError("Failed to fetch"),
    { name: "FunctionsRelayError", context: { status: 502 }, message: "Relay failed" },
  ])("no cooldown for an unspent failed request: %o", async (error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    invoke.mockResolvedValue({ data: null, error });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(screen.getByRole("button", { name: "Simular" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Disponível em/ })).not.toBeInTheDocument();
  });
  it("starts cooldown after a function HTTP failure, but not a returned quota error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    invoke.mockResolvedValueOnce({ data: { error: "quota_exceeded", message: "Não há simulações suficientes." }, error: null });
    invoke.mockResolvedValueOnce({ data: null, error: { context: { status: 500 }, message: "Function failed" } });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(screen.getByRole("button", { name: "Simular" })).toBeEnabled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(screen.getByRole("button", { name: "Disponível em 60s" })).toBeDisabled();
  });
  it("does not cool down after a rejected network request, but does when all models failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    invoke.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    invoke.mockResolvedValueOnce({ data: { results: [{ model: "ChatGPT", response: "", error: true, errorMessage: "Erro HTTP 402" }] }, error: null });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(screen.getByRole("button", { name: "Simular" })).toBeEnabled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(screen.getAllByRole("button", { name: "Disponível em 60s" })).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Nenhuma das 1 IAs respondeu desta vez." })).toBeInTheDocument();
  });
  it("shows the per-consulta cost and remaining rolling-window simulations in the final footnote", async () => {
    mount();
    const footnote = await screen.findByText("(*) Esta consulta usa 2 simulações (uma por IA). Restam 58 das suas 60 simulações dos últimos 30 dias.");
    expect(footnote).toHaveAttribute("data-testid", "simulador-quota-footnote");
    expect(searchCard()).not.toContainElement(footnote);
    expect(screen.getByText("Teste como os modelos de IA respondem sobre sua marca. (*)")).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("get_simulation_quota", { p_brand_id: "11111111-1111-4111-8111-111111111111" });
  });
  it("blocks the consulta before invocation and shows the warning outside the card", async () => {
    rpc.mockResolvedValue({ data: { ...defaultQuota, remaining: 1 }, error: null });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("Restam 1 simulação e esta consulta usa 2. Em 01/01 libera mais simulações.");
    expect(searchCard()).not.toContainElement(warning);
    expect(searchCard()).not.toHaveTextContent("Restam 1 simulação e esta consulta usa 2.");
    expect(await screen.findByText("(*) Esta consulta usa 2 simulações (uma por IA). Restam 1 das suas 60 simulações dos últimos 30 dias.")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Simular" });
    expect(button).toBeDisabled(); fireEvent.click(button);
    expect(invoke).not.toHaveBeenCalled();
  });
  it("omits the release sentence when no release date is available", async () => {
    rpc.mockResolvedValue({ data: { ...defaultQuota, remaining: 1, resets_at: null }, error: null });
    mount();
    expect(await screen.findByText("Restam 1 simulação e esta consulta usa 2.")).toBeInTheDocument();
  });
  it("shows the exhausted-window message and blocks the consulta", async () => {
    rpc.mockResolvedValue({ data: { ...defaultQuota, remaining: 0 }, error: null });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("Você usou todas as simulações dos últimos 30 dias. Em 01/01 libera mais 2 simulações.");
    expect(searchCard()).not.toContainElement(warning);
    expect(await screen.findByText("(*) Esta consulta usa 2 simulações (uma por IA). Restam 0 das suas 60 simulações dos últimos 30 dias.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Simular" })).toBeDisabled();
  });
  it("uses the São Paulo calendar day and singular release count", async () => {
    rpc.mockResolvedValue({ data: { ...defaultQuota, remaining: 0, resets_at: "2027-01-02T02:30:00.000Z", next_release_count: 1 }, error: null });
    mount();
    expect(await screen.findByText("Você usou todas as simulações dos últimos 30 dias. Em 01/01 libera mais 1 simulação.")).toBeInTheDocument();
  });
  it("refreshes the remaining count from the successful response quota", async () => {
    invoke.mockResolvedValue({ data: {
      results: [{ model: "ChatGPT", response: "Resposta", mentionsBrand: true }],
      quota: { ...defaultQuota, used: 4, remaining: 56, charged: 2 },
    }, error: null });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(await screen.findByText("(*) Esta consulta usa 2 simulações (uma por IA). Restam 56 das suas 60 simulações dos últimos 30 dias.")).toBeInTheDocument();
  });
  it("renders neither the footnote nor its subtitle marker for admins", async () => {
    rpc.mockResolvedValue({ data: { ...defaultQuota, limit: null, remaining: null, next_release_count: 0, plano: null }, error: null });
    mount();
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    await act(async () => { await rpc.mock.results[0].value; });
    expect(screen.queryByTestId("simulador-quota-footnote")).not.toBeInTheDocument();
    expect(screen.getByText("Teste como os modelos de IA respondem sobre sua marca.")).toBeInTheDocument();
    expect(screen.queryByText(/\(\*\)/)).not.toBeInTheDocument();
  });
  it.each([
    { resetsAt: "2027-01-01T03:00:00.000Z", message: "Restam 1 simulação e esta consulta usa 2. Em 01/01 libera mais simulações." },
    { resetsAt: null, message: "Restam 1 simulação e esta consulta usa 2." },
  ])("uses the quota_exceeded release wording when resets_at is %s", async ({ resetsAt, message }) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const payload = { error: "quota_exceeded", needed: 2, remaining: 1, limit: 60, resets_at: resetsAt };
    invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify(payload), { status: 429 }), message: "HTTP error" } });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(toast).toHaveBeenCalledWith({ title: "Erro ao simular", description: message, variant: "destructive" });
  });
  it.each([
    ["quota_exceeded", "Não há simulações suficientes para esta consulta."],
    ["login_required", "Entre na sua conta para fazer uma consulta."],
    ["plan_required", "Não encontramos um plano válido para esta conta. Revise sua assinatura."],
  ])("maps the stable error code %s to a human message", async (code, message) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify({ error: code }), { status: 429 }), message: "HTTP error" } });
    mount(); fireEvent.change(input(), { target: { value: "Pergunta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Simular" })); });
    expect(toast).toHaveBeenCalledWith({ title: "Erro ao simular", description: message, variant: "destructive" });
  });
});
