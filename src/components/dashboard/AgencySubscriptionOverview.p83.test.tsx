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

describe("Assinatura atual: próxima mudança (P83)", () => {
  it("mostra o valor de hoje e a linha da mudança", () => {
    render(<AgencySubscriptionOverview {...base} nextChange={{ date: "2026-12-26", valor: 994, brandsCount: 2 }} />);
    const card = within(screen.getByTestId("agency-current-card"));
    expect(card.getByText("3 marcas")).toBeInTheDocument();
    expect(card.getByText("R$ 1.341,90")).toBeInTheDocument();
    expect(screen.getByTestId("agency-current-next-change").textContent).toBe("Em 26/12 passa para R$ 994, com 2 marcas.");
  });
  it("singular", () => {
    render(<AgencySubscriptionOverview {...base} brandsCount={2} nextChange={{ date: "2026-12-26", valor: 497, brandsCount: 1 }} />);
    expect(screen.getByTestId("agency-current-next-change").textContent).toBe("Em 26/12 passa para R$ 497, com 1 marca.");
  });
  it("sem mudança, linha ausente", () => {
    render(<AgencySubscriptionOverview {...base} />);
    expect(screen.queryByTestId("agency-current-next-change")).toBeNull();
  });
});
