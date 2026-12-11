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

const brand = (id: string, o: Record<string, unknown> = {}) => ({
  id, brand_name: `Marca ${id}`, website: "x.com", plano: null, plano_pretendido: null, score: 70, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01", ...o,
});
const view = () => render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
const card = (name: string) => screen.getAllByTestId("agency-brand-card").find((c) => within(c).queryByText(name))!;
const tile = (name: string) => within(card(name)).getByTestId("agency-tile-plano");
const trial = { plano: "presenca", isPaid: false, isTrial: true, effectiveStatus: "trial" };

describe("MarcasPage P159", () => {
  beforeEach(() => navigate.mockReset());

  it("(a) trial: brand with plano_pretendido shows its own plan, not the account plan", () => {
    sub = trial;
    brands = [brand("a", { plano_pretendido: "influencia" }), brand("b", { plano_pretendido: "presenca" })];
    view();
    expect(tile("Marca a")).toHaveTextContent("Influência");
    expect(tile("Marca a")).not.toHaveTextContent("Presença");
    expect(tile("Marca b")).toHaveTextContent("Presença");
  });

  it("(b) trial: brand without plano_pretendido falls back to the account plan", () => {
    sub = trial;
    brands = [brand("a", { plano: null, plano_pretendido: null })];
    view();
    expect(tile("Marca a")).toHaveTextContent("Presença");
  });

  it("(c) trial: plano wins over plano_pretendido", () => {
    sub = trial;
    brands = [brand("a", { plano: "autoridade", plano_pretendido: "presenca" })];
    view();
    expect(tile("Marca a")).toHaveTextContent("Autoridade");
    expect(tile("Marca a")).not.toHaveTextContent("Presença");
  });

  it("(d) trial: unknown plano_pretendido falls back to the account plan without crashing", () => {
    sub = trial;
    brands = [brand("a", { plano: null, plano_pretendido: "xyz" })];
    view();
    expect(tile("Marca a")).toHaveTextContent("Presença");
  });

  it("(e) paid agency: brand without plano still shows Sem plano (P82 unchanged)", () => {
    sub = { plano: "presenca", isPaid: true, isTrial: false };
    brands = [brand("a", { plano: null, plano_pretendido: "influencia" })];
    view();
    expect(tile("Marca a")).toHaveTextContent("Sem plano");
    expect(tile("Marca a")).not.toHaveTextContent("Influência");
  });
});
