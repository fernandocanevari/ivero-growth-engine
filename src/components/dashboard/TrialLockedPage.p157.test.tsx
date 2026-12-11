import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import React from "react";

const invoke = vi.fn();
const account = { accountType: "agency", agencyName: "Ag", isLoading: false, isAgency: true };

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1", email: "a@x.com", user_metadata: {} } } }) },
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
  },
}));
vi.mock("@/hooks/useAccountType", () => ({ useAccountType: () => account }));
vi.mock("@/hooks/useSubscriptionStatus", () => ({
  useSubscriptionStatus: () => ({
    plano: "presenca", isLoading: false, isAdmin: false, effectiveStatus: "inadimplente",
    hasAsaasSubscription: true, cicloContratado: "mensal", ciclosPagos: 0, countedPaymentIds: [],
  }),
}));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));

import { TrialLockedPage } from "./TrialLockedPage";
import { AGENCY_BILLING_PATH } from "@/hooks/useUpgradeEntry";

function withRouter(ui: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route path="/dashboard" element={<>{ui}</>} />
        <Route path={AGENCY_BILLING_PATH} element={<div>PAGINA_FATURAMENTO_AGENCIA</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("TrialLockedPage P157", () => {
  beforeEach(() => invoke.mockReset());

  it("awaitingFirstPayment: badge, box text, no trial list, button goes to agency billing", async () => {
    withRouter(<TrialLockedPage title="Plano de Ação" description="x" requiredTier="presenca" awaitingFirstPayment />);
    expect(screen.getByText("Aguardando pagamento")).toBeInTheDocument();
    expect(screen.getByText("Suas marcas serão liberadas assim que o primeiro pagamento da agência for confirmado.")).toBeInTheDocument();
    expect(screen.queryByText("Disponível no seu trial agora")).toBeNull();
    expect(screen.queryByText(/Fazer upgrade/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Ver cobrança/ }));
    expect(await screen.findByText("PAGINA_FATURAMENTO_AGENCIA")).toBeTruthy();
    expect(invoke).not.toHaveBeenCalled();
  });
  it("without the prop: trial list and upgrade button remain", () => {
    withRouter(<TrialLockedPage title="Plano de Ação" description="x" requiredTier="presenca" />);
    expect(screen.getByText("Disponível no seu trial agora")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Fazer upgrade/ })).toBeInTheDocument();
    expect(screen.queryByText("Aguardando pagamento")).toBeNull();
  });
});
