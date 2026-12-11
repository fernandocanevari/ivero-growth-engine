import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import React from "react";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } },
}));
vi.mock("react-router-dom", () => ({
  Navigate: () => null,
  useSearchParams: () => [new URLSearchParams("")],
}));
vi.mock("framer-motion", () => ({
  motion: { div: ({ initial: _i, animate: _a, transition: _t, ...p }: Record<string, unknown>) => <div {...(p as React.ComponentProps<"div">)} /> },
}));
vi.mock("@/hooks/useAccountType", () => ({
  useAccountType: () => ({ isAgency: false, isLoading: false }),
}));
const refresh = vi.fn(async () => {});
const STATUS: Record<string, unknown> = {};
vi.mock("@/hooks/useSubscriptionStatus", () => ({ useSubscriptionStatus: () => STATUS }));
const reload = vi.fn(async () => {});
const BILLING = { invoices: [], next: null, overdue: null, isLoading: false, reload };
vi.mock("@/hooks/useBillingInvoices", () => ({
  useBillingInvoices: () => BILLING,
  INVOICE_STATUS_LABEL: {},
}));
const openUpgrade = vi.fn();
vi.mock("@/hooks/useUpgradeEntry", () => ({ useUpgradeEntry: () => ({ openUpgrade }) }));
vi.mock("@/components/dashboard/UpgradeModal", () => ({ UpgradeModal: () => null }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));
vi.mock("@/lib/reconcile-pending", () => ({ reconcilePendingPayment: async () => null }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));

import AssinaturaPage from "./AssinaturaPage";
import { formatDateBR } from "@/lib/date-display";

const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const dialogText = async () => {
  render(<AssinaturaPage />);
  // Inadimplente uses the outline Cancelar button on the current-plan card.
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  const dialog = await screen.findByRole("dialog", { name: "Cancelar assinatura?" });
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Confirmar cancelamento" })).not.toBeDisabled());
  return dialog.textContent?.replace(/\u00a0/g, " ") ?? "";
};

beforeEach(() => {
  for (const key of Object.keys(STATUS)) delete STATUS[key];
  Object.assign(STATUS, {
    plano: "influencia", status: "inadimplente", canceladoAcessoAte: null,
    dataVencimento: "2099-01-15T00:00:00.000Z", trialEndsAt: null,
    effectiveStatus: "inadimplente", isLoading: false, refresh,
    cicloContratado: "mensal", ciclosPagos: 0, compromissoMeses: 12,
    carenciaAte: null, isPaid: true, multaPendente: null,
  });
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { ok: true, multa: { valor: 0, ciclos: 0 }, emCompromisso: false }, error: null });
});

describe("P155 — never-paid overdue individual cancellation copy", () => {
  it("a. 0 paid cycles, grace 2 days ahead: access continues to the grace date, never already paid", async () => {
    const grace = daysFromNow(2);
    STATUS.carenciaAte = grace;
    const text = await dialogText();
    expect(text).toContain("nenhuma nova mensalidade será cobrada");
    expect(text).toContain("continua até");
    expect(text).toContain(formatDateBR(grace));
    expect(text).not.toContain("já pago");
  });

  it("b. 0 paid cycles, grace 2 days ago: no continued-access or already-paid promise", async () => {
    STATUS.carenciaAte = daysFromNow(-2);
    const text = await dialogText();
    expect(text).toContain("nenhuma nova mensalidade será cobrada");
    expect(text).not.toContain("continua até");
    expect(text).not.toContain("já pago");
  });

  it("c. 1 paid cycle, due 2099-01-15: original paid-period copy remains", async () => {
    STATUS.ciclosPagos = 1;
    const text = await dialogText();
    expect(text).toContain("A recorrência é encerrada e nada mais será cobrado.");
    expect(text).toContain("o fim do período já pago");
  });

  it("d. paid cycles omitted, grace 2 days ahead: undefined never matches numeric 0", async () => {
    delete STATUS.ciclosPagos;
    STATUS.carenciaAte = daysFromNow(2);
    const text = await dialogText();
    expect(text).toContain("A recorrência é encerrada e nada mais será cobrado.");
    expect(text).toContain("o fim do período já pago");
  });
});
