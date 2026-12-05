import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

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

import { AgencyBillingFrame } from "./AgencySubscriptionOverview";

const cancel = { ciclosPagos: 1, dataVencimento: "2026-12-20", onCancelled: () => {} };
const base = { plano: "presenca", trialEndsAt: null, carenciaAte: null, isPaid: true, statusLoading: false, brandsCount: 2, valorTotal: 994, descontoPct: 0 };
const frame = () => render(<AgencyBillingFrame effectiveStatus="ativo" {...base} cancel={cancel}><div /></AgencyBillingFrame>);

describe("AgencyBillingFrame centered cancel footer (P120)", () => {
  it("1. footer has justify-center and text-center", () => {
    frame();
    expect(screen.getByTestId("agency-cancel-footer")).toHaveClass("justify-center", "text-center");
  });

  it("2. cancel link keeps its text and opens the same dialog", async () => {
    frame();
    const link = screen.getByTestId("agency-cancel-footer-link");
    expect(link).toHaveTextContent("Cancelar assinatura");
    fireEvent.click(link);
    expect(await screen.findByRole("dialog", { name: "Cancelar assinatura?" })).toBeInTheDocument();
  });
});