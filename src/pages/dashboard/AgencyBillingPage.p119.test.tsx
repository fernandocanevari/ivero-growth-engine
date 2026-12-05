import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let subRow: Record<string, unknown> | null = null;
let status: Record<string, unknown> = {};
let brands: Record<string, unknown>[] = [];
const invoke = vi.fn();

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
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
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency: true, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({ useAgencyBrands: () => ({ data: brands, isLoading: false }) }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => status }));

import AgencyBillingPage from "./AgencyBillingPage";

const renderPage = () => render(<QueryClientProvider client={new QueryClient()}><AgencyBillingPage /></QueryClientProvider>);
const future = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const subscribedSetup = (effectiveStatus: string) => {
  subRow = { status: effectiveStatus, ciclo_contratado: "mensal", asaas_subscription_id: "sub_1", valor_consolidado: 497, desconto_volume_pct: 0 };
  status = { effectiveStatus, isLoading: false, isPaid: effectiveStatus === "ativo", plano: "presenca", trialEndsAt: null, carenciaAte: null };
};

beforeEach(() => {
  subRow = null;
  status = { effectiveStatus: "trial", isLoading: false, isPaid: false, plano: "presenca", trialEndsAt: null, carenciaAte: null };
  brands = [{ id: "b1", brand_name: "Marca b1", plano: "presenca", plano_pretendido: null, pendente: null }];
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { success: true, invoices: [], next: null, overdue: null }, error: null });
});

describe("AgencyBillingPage P119: volume pills", () => {
  it("1. paid account hides the volume pill", async () => {
    subscribedSetup("ativo");
    renderPage();
    await screen.findByTestId("agency-current-card");
    expect(screen.queryByText("3+ marcas: 10%")).not.toBeInTheDocument();
  });

  it("2. overdue account hides the volume pill", async () => {
    subscribedSetup("inadimplente");
    renderPage();
    await screen.findByTestId("agency-current-card");
    expect(screen.queryByText("3+ marcas: 10%")).not.toBeInTheDocument();
  });

  it("3. trial with card hides the volume pill", async () => {
    subscribedSetup("trial");
    status.trialEndsAt = future();
    renderPage();
    await screen.findByTestId("agency-trial-firstcharge");
    expect(screen.queryByText("3+ marcas: 10%")).not.toBeInTheDocument();
  });

  it("4. not-yet-subscribed account keeps the volume pill", async () => {
    renderPage();
    await screen.findByTestId("agency-quote");
    expect(screen.getByText("3+ marcas: 10%")).toBeInTheDocument();
  });

  it("5. cancelled account with access running keeps the volume pill", async () => {
    subscribedSetup("cancelado");
    status.canceladoAcessoAte = future();
    renderPage();
    await screen.findByTestId("agency-quote");
    expect(screen.getByText("3+ marcas: 10%")).toBeInTheDocument();
  });
});