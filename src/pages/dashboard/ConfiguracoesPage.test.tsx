import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  plan: "presenca" as string | null, admin: false,
  trial: undefined as boolean | undefined, chosen: undefined as string | null | undefined,
  rows: [] as { nome: string }[],
  settings: { id: "brand", brand_name: "Marca", website: "site", sector: "Setor" },
  replace: vi.fn(), update: vi.fn(), toast: vi.fn(),
}));
vi.mock("@/hooks/useBrandSettings", () => ({ useBrandSettings: () => ({ data: mocks.settings, isLoading: false }), useUpdateBrandSettings: () => ({ mutate: mocks.update, isPending: false }) }));
vi.mock("@/hooks/useCompetitors", () => ({ useCompetitors: () => ({ data: mocks.rows }), useReplaceCompetitors: () => ({ mutateAsync: mocks.replace }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => ({ plano: mocks.plan, isAdmin: mocks.admin, isTrial: mocks.trial, planoPretendido: mocks.chosen }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toast }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getUser: async () => ({ data: { user: { id: "user" } } }) }, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) } }));
vi.mock("@/components/dashboard/BrandCoverageSection", () => ({ BrandCoverageSection: () => null, validateBrandCoverage: () => null }));
vi.mock("@/components/dashboard/BrandProfileModal", () => ({ default: () => null }));
import ConfiguracoesPage from "./ConfiguracoesPage";

function mount(count: number, plan: string | null = "presenca", admin = false) {
  mocks.plan = plan; mocks.admin = admin;
  mocks.rows = Array.from({ length: count }, (_, i) => ({ nome: `Rival ${i + 1}` }));
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ConfiguracoesPage /></MemoryRouter></QueryClientProvider>);
}
const addButton = () => screen.getByRole("button", { name: "Adicionar concorrente" });
const input = () => screen.getByPlaceholderText("Nome do concorrente");
function add(name = "Novo rival") { fireEvent.change(input(), { target: { value: name } }); fireEvent.click(addButton()); }
beforeEach(() => { vi.clearAllMocks(); mocks.trial = undefined; mocks.chosen = undefined; });

describe("cadastro de concorrentes nas Configurações", () => {
  it("Presença permite o quinto e bloqueia o sexto", () => {
    mount(4); expect(screen.getByText("4 de 5 concorrentes")).toBeInTheDocument(); add();
    expect(screen.getByText("Novo rival")).toBeInTheDocument(); expect(addButton()).toBeDisabled(); expect(input()).toBeDisabled();
    expect(screen.getByText("Você chegou ao limite de 5 concorrentes do plano Presença. O plano Influência permite até 10.")).toBeInTheDocument();
    fireEvent.change(input(), { target: { value: "Sexto" } }); fireEvent.keyDown(input(), { key: "Enter" });
    expect(screen.queryByText("Sexto")).not.toBeInTheDocument(); expect(input()).toHaveValue("Sexto");
  });
  it("Presença com cinco já chega bloqueada", () => { mount(5); expect(addButton()).toBeDisabled(); expect(screen.getByText(/Você chegou ao limite de 5 concorrentes/)).toBeInTheDocument(); });
  it("Influência permite o décimo", () => { mount(9, "influencia"); add(); expect(screen.getByText("10 de 10 concorrentes")).toBeInTheDocument(); expect(addButton()).toBeDisabled(); });
  it("Influência com dez bloqueia com mensagem própria", () => {
    mount(10, "influencia"); expect(addButton()).toBeDisabled();
    expect(screen.getByText("Você chegou ao limite de 10 concorrentes do plano Influência. O plano Autoridade não tem limite.")).toBeInTheDocument();
  });
  it("Autoridade com quinze pode adicionar sem mensagem de limite", () => {
    mount(15, "autoridade"); add(); expect(screen.getByText("16 concorrentes cadastrados")).toBeInTheDocument();
    expect(addButton()).toBeEnabled(); expect(screen.queryByText(/Você chegou ao limite|Os atuais continuam/)).not.toBeInTheDocument();
  });
  it("sete em Presença são preservados, sem inclusão", () => {
    mount(7); expect(screen.getAllByRole("button", { name: /^Remover Rival/ })).toHaveLength(7); expect(addButton()).toBeDisabled();
    expect(screen.getByText("Você tem 7 concorrentes e o seu plano permite 5. Os atuais continuam sendo acompanhados; para incluir outro, remova algum ou mude de plano.")).toBeInTheDocument();
  });
  it("remover no limite reabilita a inclusão", () => {
    mount(5); fireEvent.click(screen.getByRole("button", { name: "Remover Rival 1" })); expect(addButton()).toBeEnabled(); expect(input()).toBeEnabled(); add(); expect(screen.getByText("Novo rival")).toBeInTheDocument();
  });
  it("admin nunca é bloqueado", () => { mount(15, "presenca", true); add(); expect(addButton()).toBeEnabled(); expect(screen.getByText("16 concorrentes cadastrados")).toBeInTheDocument(); });
  it("trial sem plano usa Presença", () => { mount(5, null); expect(addButton()).toBeDisabled(); expect(screen.getByText(/Você chegou ao limite de 5 concorrentes/)).toBeInTheDocument(); });
  it("nome vazio e duplicado mantêm o comportamento anterior", () => {
    mount(4); add("  "); expect(screen.getByText("4 de 5 concorrentes")).toBeInTheDocument(); add("rival 1"); expect(input()).toHaveValue(""); expect(screen.getByText("4 de 5 concorrentes")).toBeInTheDocument();
  });
  it("salva os sete antigos acima do limite sem remover nenhum", async () => {
    mount(7); fireEvent.click(screen.getByRole("button", { name: "Salvar Alterações" }));
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith({ brandId: "brand", names: mocks.rows.map(row => row.nome) }));
  });
  it("a guarda impede salvar inclusão obsoleta após redução do plano", async () => {
    const view = mount(5, "autoridade"); add(); mocks.plan = "presenca";
    view.rerender(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ConfiguracoesPage /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Salvar Alterações" }));
    await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ title: "Limite de concorrentes do plano", variant: "destructive" }));
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});

describe("limite do plano escolhido durante o trial", () => {
  it("trial Autoridade com quinze concorrentes continua podendo adicionar", () => {
    mocks.trial = true; mocks.chosen = "autoridade";
    mount(15, null); expect(input()).toBeEnabled(); add();
    expect(screen.getByText("16 concorrentes cadastrados")).toBeInTheDocument();
    expect(addButton()).toBeEnabled();
    expect(screen.queryByText(/Você chegou ao limite|Os atuais continuam/)).not.toBeInTheDocument();
  });
  it("trial Influência bloqueia no décimo com a mensagem do plano escolhido", () => {
    mocks.trial = true; mocks.chosen = "influencia";
    mount(10, null); expect(addButton()).toBeDisabled(); expect(input()).toBeDisabled();
    expect(screen.getByText("10 de 10 concorrentes")).toBeInTheDocument();
    expect(screen.getByText("Você chegou ao limite de 10 concorrentes do plano Influência. O plano Autoridade não tem limite.")).toBeInTheDocument();
  });
  it("trial sem escolha bloqueia no quinto com a mensagem Presença", () => {
    mocks.trial = true; mocks.chosen = null;
    mount(5, null); expect(addButton()).toBeDisabled(); expect(input()).toBeDisabled();
    expect(screen.getByText("5 de 5 concorrentes")).toBeInTheDocument();
    expect(screen.getByText("Você chegou ao limite de 5 concorrentes do plano Presença. O plano Influência permite até 10.")).toBeInTheDocument();
  });
  it("pagante Presença com Autoridade pretendido continua bloqueado no quinto", () => {
    mocks.trial = false; mocks.chosen = "autoridade";
    mount(5, "presenca"); expect(addButton()).toBeDisabled(); expect(input()).toBeDisabled();
    expect(screen.getByText("5 de 5 concorrentes")).toBeInTheDocument();
    expect(screen.getByText("Você chegou ao limite de 5 concorrentes do plano Presença. O plano Influência permite até 10.")).toBeInTheDocument();
  });
});