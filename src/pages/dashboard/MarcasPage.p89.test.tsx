import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
const banner = /Para gerenciar várias marcas com desconto por volume/;

describe("MarcasPage P89 banner", () => {
  beforeEach(() => navigate.mockReset());

  it("paid agency: banner hidden, unplanned card keeps Escolher plano", () => {
    sub = { plano: "presenca", isPaid: true, isTrial: false };
    brands = four();
    view();
    expect(screen.queryByText(banner)).toBeNull();
    expect(screen.queryByRole("button", { name: "Escolher planos" })).toBeNull();
    expect(within(card("Atacadão")).getByRole("button", { name: "Escolher plano" })).toBeInTheDocument();
  });

  it("not paid: banner shown", () => {
    sub = { plano: "presenca", isPaid: false, isTrial: false };
    brands = four();
    view();
    expect(screen.getByText(banner)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Escolher planos" })).toBeInTheDocument();
  });

  it("trial: banner shown", () => {
    sub = { plano: "presenca", isPaid: true, isTrial: true };
    brands = four();
    view();
    expect(screen.getByText(banner)).toBeInTheDocument();
  });
});
