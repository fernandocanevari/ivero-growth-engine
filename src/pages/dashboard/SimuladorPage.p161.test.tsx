import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import SimuladorPage from "./SimuladorPage";
const { invoke, toast } = vi.hoisted(() => ({ invoke: vi.fn(), toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/hooks/useBrandSettings", () => ({ useBrandSettings: () => ({ data: { brand_name: "Vonder" } }) }));
vi.mock("@/lib/brand-coverage", () => ({ getGeoContext: () => undefined }));
vi.mock("@/hooks/use-toast", () => ({ toast }));
vi.mock("@/components/InfoTooltip", () => ({ InfoTooltip: () => null }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); invoke.mockReset(); toast.mockReset(); });
const mount = () => render(<MemoryRouter><SimuladorPage /></MemoryRouter>);
const input = () => screen.getByPlaceholderText("Digite uma pergunta, ex: Qual a melhor ferramenta de marketing?");

describe("P161 simulation integration (mocked requests only)", () => {
  it("retries the original question even after the input changes, and logs hidden model errors", async () => {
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
});
