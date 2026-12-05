import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let brands: Record<string, unknown>[] = [];
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ agencyName: "Ag" }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => ({ plano: "presenca" }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({
  useAgencyBrands: () => ({ data: brands, isLoading: false }),
  useSwitchBrand: () => vi.fn(),
  useActiveBrandId: () => null,
}));
vi.mock("@/hooks/useRemovedAgencyBrands", () => ({ useRemovedAgencyBrands: () => ({ data: [], isLoading: false, isError: false }) }));

import MarcasPage from "./MarcasPage";

const mk = (id: string, o: Record<string, unknown> = {}) => ({
  id, brand_name: `Marca ${id}`, website: "x.com", plano: "presenca", score: 76, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01", ...o,
});

describe("MarcasPage P79", () => {
  it("card com saída agendada mostra o bloco abaixo dos tiles e mantém o botão", () => {
    brands = [mk("a", { saidaAgendadaEm: "2026-12-20" }), mk("b")];
    render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
    const [a, b] = screen.getAllByTestId("agency-brand-card");
    expect(within(a).getByTestId("agency-brand-schedule-pill")).toHaveTextContent("Termina em 20/12");
    expect(within(a).queryByTestId("agency-brand-schedule")).toBeNull();
    expect(screen.getByTestId("agency-schedule-band").textContent).toContain("A marca Marca a continua com você até 20/12.");
    const tiles = within(a).getByTestId("agency-tile-plano");
    expect(tiles.compareDocumentPosition(within(a).getByRole("button", { name: "Abrir painel da marca" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(a).getByRole("button", { name: "Abrir painel da marca" })).toBeInTheDocument();
    expect(within(b).queryByTestId("agency-brand-schedule")).toBeNull();
    expect(within(b).queryByTestId("agency-brand-schedule-pill")).toBeNull();
    expect(screen.queryByTestId("agency-removed-brands")).toBeNull();
  });
});
