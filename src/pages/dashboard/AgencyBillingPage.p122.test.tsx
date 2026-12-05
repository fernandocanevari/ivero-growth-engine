import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
let brands: Record<string, unknown>[] = [];
const invoke = vi.fn();

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
let removed: unknown[] = [];
vi.mock("@/hooks/useRemovedAgencyBrands", () => ({ useRemovedAgencyBrands: () => ({ data: removed, isLoading: false, isError: false }) }));
vi.mock("@/lib/brand-scope", () => ({ getBrandScope: async () => null, invalidateBrandScope: () => {}, setActiveBrand: () => {} }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "in"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data: subRow, error: null });
  return {
    supabase: {
      from: () => q,
      functions: { invoke: (...a: unknown[]) => invoke(...a) },
      auth: {
        getUser: async () => ({ data: { user: { id: "u1" } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  };
});
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn(), Navigate: () => null }));
vi.mock("@/hooks/useAuthUserId", () => ({ useAuthUserId: () => ({ userId: "u1" }) }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency: true, isLoading: false, agencyName: "Agência 02" }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({ useAgencyBrands: () => ({ data: brands, isLoading: false }), useSwitchBrand: () => vi.fn(), useActiveBrandId: () => null }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => status }));

import AgencyBillingPage from "./AgencyBillingPage";
import MarcasPage from "./MarcasPage";

const removedBrand = { id: "r1", brand_name: "Selmi", website: "", sector: "", plano: "presenca", removed_at: "2026-11-30", score: 75, vitrineTerms: 0, pendente: null };
const brand = (id: string, plano: string | null) => ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: plano ? null : "presenca", pendente: null });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const paidSetup = () => {
  subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
  status = { effectiveStatus: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null };
};
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P122", () => {
  it("paid: removed brands card between brands and payment sections", async () => {
    paidSetup(); brands = [brand("b1", "presenca")]; removed = [removedBrand];
    renderPage();
    await screen.findByTestId("agency-current-card");
    const card = screen.getByTestId("agency-removed-brands");
    expect(within(card).getByText("Marcas desativadas")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Reativar marca" })).toBeInTheDocument();
    expect(follows(screen.getByTestId("agency-section-brands"), card)).toBe(true);
    expect(follows(card, screen.getByTestId("agency-section-payment"))).toBe(true);
  });

  it("no removed brands: card absent", async () => {
    paidSetup(); brands = [brand("b1", "presenca")]; removed = [];
    renderPage();
    await screen.findByTestId("agency-current-card");
    expect(screen.queryByTestId("agency-removed-brands")).toBeNull();
  });

  it("MarcasPage no longer shows the card", () => {
    status = { plano: "presenca", isPaid: true, isTrial: false }; removed = [removedBrand];
    brands = [{ id: "a", brand_name: "Marca a", website: "a.com", plano: "influencia", score: 76, delta: null, vitrineTerms: 0, onboarding_completed_at: "2026-11-01" }];
    render(<QueryClientProvider client={new QueryClient()}><MarcasPage /></QueryClientProvider>);
    expect(screen.getByTestId("agency-brand-card")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-removed-brands")).toBeNull();
  });
});
