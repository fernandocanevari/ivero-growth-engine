import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";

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

import { AgencyBillingFrame, AgencySubscriptionOverview } from "./AgencySubscriptionOverview";

const cancel = { ciclosPagos: 1, dataVencimento: "2026-12-20", onCancelled: () => {} };
const base = { plano: "presenca", trialEndsAt: null, carenciaAte: null, isPaid: true, statusLoading: false, brandsCount: 2, valorTotal: 994, descontoPct: 0 };
const frame = (status: string, withCancel = true) =>
  render(<AgencyBillingFrame effectiveStatus={status} {...base} cancel={withCancel ? cancel : undefined}><div /></AgencyBillingFrame>);

describe("AgencyBillingFrame cancel footer (P117)", () => {
  it("no Cancelar button in the current card", () => {
    frame("ativo");
    expect(within(screen.getByTestId("agency-current-card")).queryByRole("button", { name: "Cancelar" })).toBeNull();
  });

  it("footer link after the invoice history", () => {
    frame("ativo");
    const link = screen.getByTestId("agency-cancel-footer-link");
    expect(link).toHaveTextContent("Cancelar assinatura");
    expect(screen.getByTestId("agency-section-history").compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("clicking the link opens the cancel dialog", async () => {
    frame("ativo");
    fireEvent.click(screen.getByTestId("agency-cancel-footer-link"));
    expect(await screen.findByRole("dialog", { name: "Cancelar assinatura?" })).toBeInTheDocument();
  });

  it("no footer when cancelled or without cancel prop", () => {
    const { unmount } = frame("cancelado");
    expect(screen.queryByTestId("agency-cancel-footer")).toBeNull();
    unmount();
    frame("ativo", false);
    expect(screen.queryByTestId("agency-cancel-footer")).toBeNull();
  });

  it("direct overview with onCancelClick keeps its Cancelar button", () => {
    render(<AgencySubscriptionOverview effectiveStatus="ativo" {...base} invoices={[]} next={null} overdue={null} invoicesLoading={false} onCancelClick={() => {}} />);
    expect(within(screen.getByTestId("agency-current-card")).getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
  });
});
