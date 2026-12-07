import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
import { AgencyRemovedBrands } from "@/components/dashboard/AgencyRemovedBrands";

const removedBrand = { id: "r1", brand_name: "Selmi", website: "", sector: "", plano: "presenca", removed_at: "2026-11-30", score: 75, vitrineTerms: 0, pendente: null };
const brand = (id: string, plano: string | null) => ({ id, brand_name: `Marca ${id}`, plano, plano_pretendido: plano ? null : "presenca", pendente: null });
const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const renderRemoved = (overdue?: boolean) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      {overdue ? <AgencyRemovedBrands overdue /> : <AgencyRemovedBrands />}
    </QueryClientProvider>,
  );
const paidSetup = () => {
  subRow = { status: "ativo", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
  status = { effectiveStatus: "ativo", isLoading: false, isPaid: true, plano: "presenca", trialEndsAt: null, carenciaAte: null };
};
const overdueSetup = () => {
  subRow = { status: "inadimplente", ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
  status = { effectiveStatus: "inadimplente", isLoading: false, isPaid: false, plano: "presenca", trialEndsAt: null, carenciaAte: null };
};

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P139", () => {
  it("overdue: removed brand shows the note and no Reativar marca nor price line", async () => {
    overdueSetup(); brands = [brand("b1", "presenca")]; removed = [removedBrand];
    renderPage();
    await screen.findByTestId("agency-current-card");
    const card = screen.getByTestId("agency-removed-brands");
    expect(within(card).getByText("Selmi")).toBeInTheDocument();
    expect(within(card).getByText(/Saiu em/)).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Reativar marca" })).toBeNull();
    expect(within(card).queryByText(/A partir de R\$/)).toBeNull();
    expect(screen.getByTestId("agency-removed-overdue-note").textContent).toBe("Assim que a mensalidade for paga, você poderá reativar as marcas.");
  });

  it("active: Reativar marca stays and the note is absent", async () => {
    paidSetup(); brands = [brand("b1", "presenca")]; removed = [removedBrand];
    renderPage();
    await screen.findByTestId("agency-current-card");
    const card = screen.getByTestId("agency-removed-brands");
    expect(within(card).getByRole("button", { name: "Reativar marca" })).toBeInTheDocument();
    expect(within(card).getByText(/A partir de R\$/)).toBeInTheDocument();
    expect(screen.queryByTestId("agency-removed-overdue-note")).toBeNull();
  });

  it("overdue with only a pending removed brand: no note", async () => {
    overdueSetup(); brands = [brand("b1", "presenca")];
    removed = [{ ...removedBrand, pendente: { plano: "presenca", invoiceUrl: "https://i/x", diferenca: 120.5 } }];
    renderPage();
    await screen.findByTestId("agency-current-card");
    expect(screen.queryByTestId("agency-removed-overdue-note")).toBeNull();
    expect(screen.getByTestId("agency-removed-pending").textContent).toBe("Aguardando pagamento");
  });

  it("component level: overdue hides Reativar marca, without the prop it stays", () => {
    removed = [removedBrand];
    const first = renderRemoved(true);
    expect(screen.queryByRole("button", { name: "Reativar marca" })).toBeNull();
    first.unmount();
    renderRemoved();
    expect(screen.getByRole("button", { name: "Reativar marca" })).toBeInTheDocument();
  });
});
