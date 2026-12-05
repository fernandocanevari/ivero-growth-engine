import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/access-cache", () => ({ invalidateAccessCache: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getUser: async () => ({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) }, functions: { invoke: vi.fn(async () => ({ data: { success: true, invoices: [], next: null, overdue: null }, error: null })) } } }));

import { AgencySubscriptionOverview, AgencyCancelledFrame } from "./AgencySubscriptionOverview";

const base = {
  effectiveStatus: "ativo", plano: "presenca", trialEndsAt: null, carenciaAte: null, isPaid: true, statusLoading: false,
  brandsCount: 3, valorTotal: 2061.9, descontoPct: 10, invoices: [], next: null, overdue: null, invoicesLoading: false,
};
const nc = { date: "2027-01-26", valor: 1794, brandsCount: 2 };
const NEW = "A marca ibis continua com você até 26/01. Depois disso, a mensalidade passa para R$ 1.794, com 2 marcas.";
const txt = (el: HTMLElement) => (el.textContent ?? "").replace(/\u00a0/g, " ");
const lv = { name: "ibis", date: "2027-01-26" };
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("P124: next-change band", () => {
  it("(1) band contains the line", () => {
    render(<AgencySubscriptionOverview {...base} nextChange={nc} leaving={lv} />);
    const band = screen.getByTestId("agency-next-change-band");
    expect(txt(within(band).getByTestId("agency-current-next-change"))).toBe(NEW);
  });
  it("(2) not in the current card; band after both cards", () => {
    render(<AgencySubscriptionOverview {...base} nextChange={nc} leaving={lv} />);
    const band = screen.getByTestId("agency-next-change-band");
    expect(within(screen.getByTestId("agency-current-card")).queryByTestId("agency-current-next-change")).toBeNull();
    expect(follows(screen.getByTestId("agency-current-card"), band)).toBe(true);
    expect(follows(screen.getByTestId("agency-next-charge"), band)).toBe(true);
  });
  it("(3) nextChangeInRow hides band and line", () => {
    render(<AgencySubscriptionOverview {...base} nextChange={nc} leaving={lv} nextChangeInRow />);
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
    expect(screen.queryByTestId("agency-current-next-change")).toBeNull();
  });
  it("(4) no nextChange: no band", () => {
    render(<AgencySubscriptionOverview {...base} />);
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
  });
  it("(5) cancelled frame keeps the line in the card", () => {
    render(<AgencyCancelledFrame brandsCount={3} acessoAte="2027-01-26T15:00:00Z" nextChange={nc} leaving={lv}><div /></AgencyCancelledFrame>);
    expect(within(screen.getByTestId("agency-current-card")).getByTestId("agency-current-next-change")).toBeInTheDocument();
    expect(screen.queryByTestId("agency-next-change-band")).toBeNull();
  });
});
