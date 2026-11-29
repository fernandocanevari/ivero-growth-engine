import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let brands: Record<string, unknown>[] = [];
let sub: Record<string, unknown> = {};
const navigate = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ agencyName: "Agência 02" }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => sub }));
vi.mock("@/hooks/useAgencyBrands", () => ({
  useAgencyBrands: () => ({ data: brands, isLoading: false }),
  useSwitchBrand: () => vi.fn(),
  useActiveBrandId: () => null,
}));
vi.mock("@/hooks/useRemovedAgencyBrands", () => ({ useRemovedAgencyBrands: () => ({ data: [], isLoading: false, isError: false }) }));

import MarcasPage from "./MarcasPage";

const mk = (id: string, o: Record<string, unknown> = {}) => ({
  id, brand_name: `Marca ${id}`, website: "x.com", plano: "influencia", score: 76, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01", ...o,
});
const four = () => [mk("a"), mk("b"), mk("c"), mk("d", { brand_name: "Atacadão", plano: null })];
const view = () => render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
const card = (name: string) => screen.getAllByTestId("agency-brand-card").find((c) => within(c).queryByText(name))!;

describe("MarcasPage P82", () => {
  beforeEach(() => navigate.mockReset());

  it("paid agency: unplanned card shows Sem assinatura/Sem plano and CTA", () => {
    sub = { plano: "presenca", isPaid: true, isTrial: false };
    brands = four();
    view();
    expect(screen.getByText(/4 marcas · 3 na assinatura · Agência 02/)).toBeInTheDocument();
    const u = card("Atacadão");
    expect(within(u).getByTestId("agency-unplanned-pill")).toHaveTextContent("Sem assinatura");
    expect(within(u).getByTestId("agency-tile-plano")).toHaveTextContent("Sem plano");
    expect(within(u).getByText("Escolha um plano para liberar esta marca.")).toBeInTheDocument();
    expect(within(u).queryByText("Ativa")).toBeNull();
    expect(within(u).queryByText("Presença")).toBeNull();
    fireEvent.click(within(u).getByRole("button", { name: "Escolher plano" }));
    expect(navigate).toHaveBeenCalledWith("/dashboard/marcas/assinatura");
    for (const n of ["Marca a", "Marca b", "Marca c"]) {
      const c = card(n);
      expect(within(c).getByText("Ativa")).toBeInTheDocument();
      expect(within(c).getByTestId("agency-tile-plano")).toHaveTextContent("Influência");
      expect(within(c).queryByTestId("agency-unplanned-notice")).toBeNull();
    }
  });

  it.each([
    [{ plano: "presenca", isPaid: true, isTrial: true }],
    [{ plano: "presenca", isPaid: false, isTrial: false }],
  ])("trial or unpaid: nothing changes (%o)", (s) => {
    sub = s;
    brands = four();
    view();
    expect(screen.queryByText(/na assinatura/)).toBeNull();
    expect(screen.queryByTestId("agency-unplanned-pill")).toBeNull();
    expect(within(card("Atacadão")).getByTestId("agency-tile-plano")).toHaveTextContent("Presença");
  });

  it("paid agency with every brand planned keeps the title", () => {
    sub = { plano: "presenca", isPaid: true, isTrial: false };
    brands = [mk("a"), mk("b")];
    view();
    expect(screen.getByText("2 marcas · Agência 02")).toBeInTheDocument();
  });

  it("unplanned card keeps Abrir painel da marca", () => {
    sub = { plano: "presenca", isPaid: true, isTrial: false };
    brands = four();
    view();
    expect(within(card("Atacadão")).getByRole("button", { name: "Abrir painel da marca" })).toBeInTheDocument();
  });
});
