import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

import { AgencySubscriptionOverview } from "./AgencySubscriptionOverview";

const base = {
  effectiveStatus: "ativo", plano: "presenca", trialEndsAt: null, carenciaAte: null, isPaid: true, statusLoading: false,
  brandsCount: 3, valorTotal: 1341.9, descontoPct: 10, invoices: [], next: null, overdue: null, invoicesLoading: false,
};
const txt = (el: Element) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const card = () => screen.getByTestId("agency-current-card");

describe("P125: discount footnote", () => {
  it("(1) starred note replaces the old sentence", () => {
    render(<AgencySubscriptionOverview {...base} />);
    expect(txt(within(card()).getByTestId("agency-current-discount-note"))).toBe("* Desconto por volume de 10% já incluído.");
    expect(within(card()).queryByText("Desconto por volume de 10% já incluído.")).toBeNull();
  });
  it("(2) sup asterisk and price text", () => {
    render(<AgencySubscriptionOverview {...base} />);
    expect(card().querySelector("sup")?.textContent).toBe("*");
    expect(within(card()).getByText("R$ 1.341,90")).toBeInTheDocument();
  });
  it("(3) order: h2 → price → note", () => {
    render(<AgencySubscriptionOverview {...base} />);
    const h2 = within(card()).getByRole("heading", { level: 2 });
    expect(txt(h2)).toBe("3 marcas na assinatura");
    const price = within(card()).getByText("R$ 1.341,90");
    expect(follows(h2, price)).toBe(true);
    expect(follows(price, within(card()).getByTestId("agency-current-discount-note"))).toBe(true);
  });
  it("(4) 0%: no sup, no note", () => {
    render(<AgencySubscriptionOverview {...base} descontoPct={0} />);
    expect(card().querySelector("sup")).toBeNull();
    expect(screen.queryByTestId("agency-current-discount-note")).toBeNull();
  });
  it("(5) Cancelar button still rendered", () => {
    render(<AgencySubscriptionOverview {...base} onCancelClick={() => {}} />);
    expect(within(card()).getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
  });
});
