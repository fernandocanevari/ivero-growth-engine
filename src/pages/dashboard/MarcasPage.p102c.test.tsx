import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let brands: Record<string, unknown>[] = [];
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ agencyName: "Agência 02" }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => ({ plano: "presenca", isPaid: true, isTrial: false, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({
  useAgencyBrands: () => ({ data: brands, isLoading: false }),
  useSwitchBrand: () => vi.fn(),
  useActiveBrandId: () => null,
}));
vi.mock("@/hooks/useRemovedAgencyBrands", () => ({ useRemovedAgencyBrands: () => ({ data: [], isLoading: false, isError: false }) }));

import MarcasPage from "./MarcasPage";

const mk = (id: string, name: string, o: Record<string, unknown> = {}) => ({
  id, brand_name: name, website: "x.com", plano: "influencia", score: 76, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01", ...o,
});

describe("MarcasPage P102c: logo da marca", () => {
  it("card com logo mostra a imagem; sem logo mantém as iniciais", () => {
    brands = [mk("a", "Acme Corp", { logo_url: "https://x.test/acme.png" }), mk("b", "Bacio di Latte")];
    render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
    const cards = screen.getAllByTestId("agency-brand-card");
    const acme = cards.find((c) => within(c).queryByText("Acme Corp"))!;
    const bacio = cards.find((c) => within(c).queryByText("Bacio di Latte"))!;
    expect((within(acme).getByAltText("Logo Acme Corp") as HTMLImageElement).getAttribute("src")).toBe("https://x.test/acme.png");
    expect(within(bacio).getByTestId("agency-brand-avatar")).toHaveTextContent("BL");
    expect(within(bacio).queryByRole("img", { hidden: true })).toBeNull();
  });
});
