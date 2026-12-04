import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const invoke = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}));
vi.mock("@/hooks/useBillingInvoices", async (orig) => ({
  ...(await orig<object>()),
  useBillingInvoices: () => ({
    invoices: [], overdue: null, isLoading: false, reload: async () => {},
    next: { id: "p1", dueDate: "2026-12-20", value: 994, status: "PENDING", invoiceUrl: null, receiptUrl: null, billingType: "CREDIT_CARD", kind: "monthly" },
  }),
}));

import { AgencyBillingFrame, AgencySubscriptionOverview, type AgencyOverviewProps } from "./AgencySubscriptionOverview";

const next: AgencyOverviewProps["next"] = {
  id: "p1", dueDate: "2026-12-20", value: 994, status: "PENDING", invoiceUrl: null, receiptUrl: null, billingType: "CREDIT_CARD", kind: "monthly",
};

const base: AgencyOverviewProps = {
  effectiveStatus: "ativo", plano: "presenca", trialEndsAt: null, carenciaAte: null, isPaid: true, statusLoading: false,
  brandsCount: 2, valorTotal: 994, descontoPct: 0, invoices: [], next, overdue: null, invoicesLoading: false,
};

function renderFrame() {
  return render(
    <AgencyBillingFrame effectiveStatus="ativo" plano="presenca" trialEndsAt={null} carenciaAte={null} isPaid statusLoading={false} brandsCount={2} valorTotal={994} descontoPct={0}>
      <div data-testid="p115-children">Conteúdo das marcas e resumo</div>
    </AgencyBillingFrame>,
  );
}

beforeEach(() => {
  invoke.mockReset();
});

describe("AgencySubscriptionOverview P115", () => {
  it("places children before payment and payment before invoice history in AgencyBillingFrame", () => {
    renderFrame();
    const children = screen.getByTestId("p115-children");
    const payment = screen.getByTestId("agency-section-payment");
    const history = screen.getByTestId("agency-section-history");

    expect(children.compareDocumentPosition(payment) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(payment.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders Atualizar cartão once and still invokes update_card", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    invoke.mockResolvedValue({ data: { ok: true, url: "https://card" }, error: null });
    renderFrame();

    const buttons = screen.getAllByRole("button", { name: /Atualizar cartão/ });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);

    await waitFor(() => expect(invoke).toHaveBeenCalledWith("manage-subscription", { body: { action: "update_card" } }));
    expect(invoke).toHaveBeenCalledTimes(1);
    open.mockRestore();
  });

  it("keeps the payment card in direct use unless hidePaymentCard is true", () => {
    const { rerender } = render(<AgencySubscriptionOverview {...base} />);
    expect(screen.getByTestId("agency-section-payment")).toBeInTheDocument();

    rerender(<AgencySubscriptionOverview {...base} hidePaymentCard />);
    expect(screen.queryByTestId("agency-section-payment")).toBeNull();
  });
});
