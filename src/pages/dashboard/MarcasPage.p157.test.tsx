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

const brand = () => ({
  id: "b1", brand_name: "Marca b1", website: "x.com", plano: null, plano_pretendido: "presenca", score: 70, delta: null,
  vitrineTerms: 0, onboarding_completed_at: "2026-11-01",
});
const view = () => render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
const base = { plano: null, isPaid: true, isTrial: false, effectiveStatus: "inadimplente", countedPaymentIds: [] };

describe("MarcasPage P157", () => {
  beforeEach(() => navigate.mockReset());

  it("awaiting first payment: pill, tile, notice, button and subtitle", () => {
    sub = { ...base, ciclosPagos: 0 };
    brands = [brand()];
    view();
    expect(screen.getByText(/aguardando o primeiro pagamento/)).toBeInTheDocument();
    const c = screen.getByTestId("agency-brand-card");
    expect(within(c).getByTestId("agency-unplanned-pill")).toHaveTextContent("Aguardando pagamento");
    expect(within(c).getByTestId("agency-tile-plano")).toHaveTextContent("Presença");
    expect(within(c).getByText("Assim que o primeiro pagamento for confirmado, esta marca é liberada.")).toBeInTheDocument();
    expect(within(c).queryByRole("button", { name: "Escolher plano" })).toBeNull();
    fireEvent.click(within(c).getByRole("button", { name: "Ver cobrança" }));
    expect(navigate).toHaveBeenCalledWith("/dashboard/marcas/assinatura");
  });
  it("paid before (ciclosPagos 1): old texts", () => {
    sub = { ...base, ciclosPagos: 1 };
    brands = [brand()];
    view();
    expect(screen.getByText(/1 marca · 0 na assinatura/)).toBeInTheDocument();
    const c = screen.getByTestId("agency-brand-card");
    expect(within(c).getByTestId("agency-unplanned-pill")).toHaveTextContent("Sem assinatura");
    expect(within(c).getByTestId("agency-tile-plano")).toHaveTextContent("Sem plano");
    expect(within(c).getByText("Escolha um plano para liberar esta marca.")).toBeInTheDocument();
    expect(within(c).getByRole("button", { name: "Escolher plano" })).toBeInTheDocument();
    expect(screen.queryByText(/aguardando o primeiro pagamento/)).toBeNull();
  });
});
