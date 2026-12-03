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
describe("MarcasPage P104: espera a assinatura", () => {
  it("a. agência paga: só skeleton durante o carregamento; banner nunca aparece", () => {
    brands = four();
    const seen: string[] = [];
    sub = { plano: null, isPaid: false, isTrial: false, isLoading: true };
    const r = view();
    seen.push(document.body.textContent ?? "");
    expect(document.querySelector(".animate-pulse")).not.toBeNull();
    expect(screen.queryByText(banner)).toBeNull();
    expect(screen.queryByText("Sem assinatura")).toBeNull();
    sub = { plano: "presenca", isPaid: true, isTrial: false, isLoading: false };
    r.rerender(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
    seen.push(document.body.textContent ?? "");
    expect(screen.queryByText(banner)).toBeNull();
    expect(seen.some((t) => banner.test(t))).toBe(false);
  });

  it("b. trial: banner aparece após carregar", () => {
    brands = four();
    sub = { plano: "presenca", isPaid: true, isTrial: true, isLoading: false };
    view();
    expect(screen.getByText(banner)).toBeInTheDocument();
  });
});
