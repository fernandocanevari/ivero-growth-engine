import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

let isAgency = true;
let isTrial = false;
let plano: string | null = null;

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: null });
      return q;
    },
    functions: { invoke: vi.fn(async () => ({ data: null, error: null })) },
    rpc: vi.fn(),
  },
}));
vi.mock("@/hooks/useSubscriptionStatus", () => ({
  useSubscriptionStatus: () => ({
    plano: isTrial ? "presenca" : plano, isLoading: false, isPaid: true, isTrial, isAdmin: false,
    isTrialExpired: false, trialEndsAt: null, hasAsaasSubscription: true,
  }),
}));
vi.mock("@/components/ProtectedRoute", () => ({ useSubscriptionGate: () => ({ isPendingCheckout: false }) }));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => ({ isAgency, isLoading: false }) }));
vi.mock("@/hooks/useAgencyBrands", () => ({
  useAgencyBrands: () => ({ data: [{ id: "b1", brand_name: "Atacadão", plano }], isLoading: false, isError: false }),
  useActiveBrandId: () => "b1",
}));
vi.mock("@/hooks/useAdoptPendingAudit", () => ({ useAdoptPendingAudit: () => {} }));
vi.mock("@/hooks/useDashboardOnboarding", () => ({ useTrackOnboardingVisit: () => {} }));
vi.mock("@/hooks/useHasDiagnostic", () => ({ useHasDiagnostic: () => ({ hasDiagnostic: true }) }));
vi.mock("@/hooks/useBrandProfile", () => ({
  useBrandProfile: () => ({ hasCompletedBrandProfile: true, skippedRecently: false, shouldRemind: false, agencyWithoutBrand: false, isLoading: false }),
}));
vi.mock("./DashboardSidebar", () => ({ DashboardSidebar: () => <nav /> }));
vi.mock("./DashboardBreadcrumb", () => ({ DashboardBreadcrumb: () => null }));
vi.mock("./LibrarySheet", () => ({ LibrarySheet: () => null }));
vi.mock("./SupportWidget", () => ({ default: () => null }));
vi.mock("./TrialBanner", () => ({ TrialBanner: () => null }));

import DashboardLayout from "./DashboardLayout";

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/dashboard" element={<DashboardLayout />}>
          <Route path="visibilidade-ia" element={<p>conteudo</p>} />
          <Route path="marcas" element={<p>conteudo</p>} />
          <Route path="marcas/assinatura" element={<p>conteudo</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

describe("DashboardLayout P84 gate", () => {
  beforeEach(() => { isAgency = true; isTrial = false; plano = null; });

  it("(1) paid agency, plan-less brand on a brand route -> lock", () => {
    at("/dashboard/visibilidade-ia");
    expect(screen.getByTestId("agency-unplanned-lock")).toBeInTheDocument();
    expect(screen.queryByText("conteudo")).toBeNull();
  });
  it("(2) agency account routes stay open", () => {
    at("/dashboard/marcas");
    expect(screen.getByText("conteudo")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-unplanned-lock")).toBeNull();
  });
  it("(2b) billing route stays open", () => {
    at("/dashboard/marcas/assinatura");
    expect(screen.getByText("conteudo")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-unplanned-lock")).toBeNull();
  });
  it("(3) brand with plano -> outlet", () => {
    plano = "presenca";
    at("/dashboard/visibilidade-ia");
    expect(screen.getByText("conteudo")).toBeInTheDocument();
  });
  it("(4) trial agency -> outlet unchanged", () => {
    isTrial = true;
    at("/dashboard/visibilidade-ia");
    expect(screen.getByText("conteudo")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-unplanned-lock")).toBeNull();
  });
  it("(5) individual account -> outlet", () => {
    isAgency = false; plano = "presenca";
    at("/dashboard/visibilidade-ia");
    expect(screen.getByText("conteudo")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-unplanned-lock")).toBeNull();
  });
});
