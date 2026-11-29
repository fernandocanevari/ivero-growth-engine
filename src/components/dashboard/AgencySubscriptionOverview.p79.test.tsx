import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { useContext } from "react";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock("@/hooks/useBillingInvoices", async (orig) => ({
  ...(await orig<object>()),
  useBillingInvoices: () => ({
    invoices: [], overdue: null, isLoading: false, reload: async () => {},
    next: { id: "p1", dueDate: "2026-12-20", value: 994, status: "PENDING", invoiceUrl: null, receiptUrl: null, billingType: "CREDIT_CARD", kind: "monthly" },
  }),
}));

import { AgencyBillingFrame, AgencyNextDueContext } from "./AgencySubscriptionOverview";

function Probe() {
  return <span data-testid="probe">{String(useContext(AgencyNextDueContext))}</span>;
}

describe("AgencyNextDueContext (P79)", () => {
  it("o vencimento da próxima cobrança chega aos filhos da moldura; fora dela é null", () => {
    const { unmount } = render(
      <AgencyBillingFrame effectiveStatus="ativo" plano="presenca" trialEndsAt={null} carenciaAte={null} isPaid statusLoading={false} brandsCount={2} valorTotal={994} descontoPct={0}>
        <Probe />
      </AgencyBillingFrame>,
    );
    expect(screen.getByTestId("probe").textContent).toBe("2026-12-20");
    unmount();
    render(<Probe />);
    expect(screen.getByTestId("probe").textContent).toBe("null");
  });
});
