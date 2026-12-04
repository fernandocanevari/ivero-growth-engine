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

describe("P107: copy do card da agência", () => {
  it("(a) frame ativo com leaving → frase nova", () => {
    render(<AgencySubscriptionOverview {...base} nextChange={nc} leaving={{ name: "ibis", date: "2027-01-26" }} />);
    expect(txt(screen.getByTestId("agency-current-next-change"))).toBe(NEW);
  });
  it("(b) sem leaving → frase antiga", () => {
    render(<AgencySubscriptionOverview {...base} nextChange={nc} />);
    expect(txt(screen.getByTestId("agency-current-next-change"))).toBe("Em 26/01 passa para R$ 1.794, com 2 marcas.");
  });
  it("(c) frame cancelado com leaving → frase nova", () => {
    render(<AgencyCancelledFrame brandsCount={3} acessoAte="2027-01-26T15:00:00Z" nextChange={nc} leaving={{ name: "ibis", date: "2027-01-26" }}><div /></AgencyCancelledFrame>);
    expect(txt(screen.getByTestId("agency-current-next-change"))).toBe(NEW);
  });
  it("(d) título com ' na assinatura'; getByText('3 marcas') ainda acha o título", () => {
    const { unmount } = render(<AgencySubscriptionOverview {...base} />);
    const h = within(screen.getByTestId("agency-current-card")).getByText("3 marcas");
    expect(h.tagName).toBe("H2");
    expect(txt(h)).toBe("3 marcas na assinatura");
    unmount();
    render(<AgencySubscriptionOverview {...base} brandsCount={1} />);
    expect(txt(within(screen.getByTestId("agency-current-card")).getByText("1 marca"))).toBe("1 marca na assinatura");
  });
});
