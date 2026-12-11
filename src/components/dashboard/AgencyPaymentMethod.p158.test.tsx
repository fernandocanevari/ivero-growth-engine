/**
 * P158 — na tela de assinatura da agência, quando a primeira mensalidade ainda
 * não foi paga, o bloco "Forma de pagamento" não pode dizer que a cobrança
 * recorrente está ativa. Só o texto muda; markup, classes e ícone seguem iguais.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

const nextCard = {
  id: "p1", dueDate: "2026-12-09", value: 497, status: "OVERDUE",
  invoiceUrl: null, receiptUrl: null, billingType: "CREDIT_CARD", kind: "monthly" as const,
};

vi.mock("@/hooks/useBillingInvoices", async (orig) => ({
  ...(await orig<object>()),
  useBillingInvoices: () => ({
    invoices: [],
    next: nextCard,
    overdue: { id: "o1", value: 497, dueDate: "2026-12-09", invoiceUrl: null },
    isLoading: false,
    reload: async () => {},
  }),
}));

import { AgencyBillingFrame, AgencyPaymentMethod } from "./AgencySubscriptionOverview";

const paymentProps = {
  effectiveStatus: "inadimplente",
  plano: "presenca",
  next: nextCard,
  invoices: [],
  invoicesLoading: false,
  isOverdue: true,
};

const NEW_LINE = "Atualize o cartão e pague a mensalidade pendente.";
const OLD_LINE = "Cobrança recorrente da assinatura da agência.";

describe("AgencyPaymentMethod P158", () => {
  it("a. first payment still pending: says to update the card and pay the pending charge", () => {
    render(<AgencyPaymentMethod {...paymentProps} awaitingFirstPayment />);

    expect(screen.getByText("Cartão de crédito")).toBeInTheDocument();
    expect(screen.getByText(NEW_LINE)).toBeInTheDocument();
    expect(screen.queryByText("Cartão de crédito ativo")).toBeNull();
    expect(screen.queryByText(OLD_LINE)).toBeNull();
  });

  it("b. without awaitingFirstPayment: exactly the old text", () => {
    render(<AgencyPaymentMethod {...paymentProps} />);

    expect(screen.getByText("Cartão de crédito ativo")).toBeInTheDocument();
    expect(screen.getByText(OLD_LINE)).toBeInTheDocument();
    expect(screen.queryByText(NEW_LINE)).toBeNull();
  });

  it("c. through AgencyBillingFrame: the new line appears once, in one payment block only", () => {
    render(
      <AgencyBillingFrame
        effectiveStatus="inadimplente"
        plano="presenca"
        trialEndsAt={null}
        carenciaAte="2099-01-15T02:59:00.000Z"
        isPaid={false}
        statusLoading={false}
        brandsCount={1}
        valorTotal={497}
        descontoPct={0}
        awaitingFirstPayment
      >
        <div data-testid="p158-children">Conteúdo das marcas</div>
      </AgencyBillingFrame>,
    );

    expect(screen.getAllByText(NEW_LINE)).toHaveLength(1);
    expect(screen.queryByText(OLD_LINE)).toBeNull();
    expect(screen.getAllByTestId("agency-section-payment")).toHaveLength(1);
  });
});
